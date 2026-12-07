import base64
import hashlib
import hmac
import json
import secrets
import struct
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, padding, rsa


CHALLENGE_TTL_SECONDS = 300  # 5 minutes


def b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64url_decode(data: str) -> bytes:
    cleaned = data.strip()
    pad = "=" * ((4 - len(cleaned) % 4) % 4)
    return base64.urlsafe_b64decode(cleaned + pad)


def _cbor_decode(data: bytes, offset: int = 0) -> Tuple[Any, int]:
    """Minimal deterministic RFC 8949 CBOR decoder for WebAuthn attestationObject & COSE keys."""
    if offset >= len(data):
        raise ValueError("Unexpected end of CBOR data")

    initial = data[offset]
    offset += 1
    major = initial >> 5
    ai = initial & 0x1F

    def read_length(info: int, pos: int) -> Tuple[int, int]:
        if info < 24:
            return info, pos
        if info == 24:
            return data[pos], pos + 1
        if info == 25:
            return struct.unpack_from(">H", data, pos)[0], pos + 2
        if info == 26:
            return struct.unpack_from(">I", data, pos)[0], pos + 4
        if info == 27:
            return struct.unpack_from(">Q", data, pos)[0], pos + 8
        raise ValueError(f"Unsupported CBOR additional info: {info}")

    if major == 0:  # unsigned int
        val, offset = read_length(ai, offset)
        return val, offset
    if major == 1:  # negative int
        val, offset = read_length(ai, offset)
        return -1 - val, offset
    if major == 2:  # byte string
        length, offset = read_length(ai, offset)
        end = offset + length
        if end > len(data):
            raise ValueError("CBOR byte string exceeds buffer")
        return data[offset:end], end
    if major == 3:  # text string
        length, offset = read_length(ai, offset)
        end = offset + length
        if end > len(data):
            raise ValueError("CBOR text string exceeds buffer")
        return data[offset:end].decode("utf-8"), end
    if major == 4:  # array
        length, offset = read_length(ai, offset)
        arr = []
        for _ in range(length):
            item, offset = _cbor_decode(data, offset)
            arr.append(item)
        return arr, offset
    if major == 5:  # map
        length, offset = read_length(ai, offset)
        obj = {}
        for _ in range(length):
            k, offset = _cbor_decode(data, offset)
            v, offset = _cbor_decode(data, offset)
            obj[k] = v
        return obj, offset
    if major == 7:
        if ai == 20:
            return False, offset
        if ai == 21:
            return True, offset
        if ai in (22, 23):
            return None, offset
        raise ValueError(f"Unsupported CBOR simple value: {ai}")

    raise ValueError(f"Unsupported CBOR major type: {major}")


def _cose_key_to_public_key_pem(cose: Dict[Any, Any]) -> Tuple[str, int]:
    """Converts a WebAuthn COSE public key map (ES256 or RS256) into PEM format."""
    kty = cose.get(1)
    alg = cose.get(3)

    if kty == 2 and alg == -7:  # EC2 P-256 (ES256)
        crv = cose.get(-1)
        x_bytes = cose.get(-2)
        y_bytes = cose.get(-3)
        if crv != 1 or not isinstance(x_bytes, (bytes, bytearray)) or not isinstance(y_bytes, (bytes, bytearray)):
            raise ValueError("Invalid EC2 P-256 COSE key parameters")
        pub_nums = ec.EllipticCurvePublicNumbers(
            int.from_bytes(x_bytes, "big"),
            int.from_bytes(y_bytes, "big"),
            ec.SECP256R1(),
        )
        pub_key = pub_nums.public_key()
        pem = pub_key.public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        ).decode("ascii")
        return pem, -7

    if kty == 3 and alg == -257:  # RSA (RS256)
        n_bytes = cose.get(-1)
        e_bytes = cose.get(-2)
        if not isinstance(n_bytes, (bytes, bytearray)) or not isinstance(e_bytes, (bytes, bytearray)):
            raise ValueError("Invalid RSA COSE key parameters")
        pub_nums = rsa.RSAPublicNumbers(
            int.from_bytes(e_bytes, "big"),
            int.from_bytes(n_bytes, "big"),
        )
        pub_key = pub_nums.public_key()
        pem = pub_key.public_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PublicFormat.SubjectPublicKeyInfo,
        ).decode("ascii")
        return pem, -257

    raise ValueError(f"Unsupported WebAuthn COSE key type/algorithm (kty={kty}, alg={alg})")


def _spki_der_to_public_key_pem(spki_der: bytes, alg_hint: Optional[int] = None) -> Tuple[str, int]:
    """Loads a SubjectPublicKeyInfo DER public key from WebAuthn response.getPublicKey()."""
    pub_key = serialization.load_der_public_key(spki_der)
    if isinstance(pub_key, ec.EllipticCurvePublicKey):
        alg = -7
    elif isinstance(pub_key, rsa.RSAPublicKey):
        alg = -257
    else:
        raise ValueError("Unsupported public key algorithm. Use ES256 or RS256.")

    if alg_hint is not None and alg_hint != alg:
        raise ValueError("Public key type does not match declared algorithm.")

    pem = pub_key.public_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PublicFormat.SubjectPublicKeyInfo,
    ).decode("ascii")
    return pem, alg


def parse_authenticator_data(auth_data: bytes) -> Dict[str, Any]:
    """Parses raw WebAuthn authenticatorData bytes."""
    if len(auth_data) < 37:
        raise ValueError("authenticatorData is shorter than required 37 bytes.")
    rp_id_hash = auth_data[:32]
    flags = auth_data[32]
    sign_count = struct.unpack(">I", auth_data[33:37])[0]
    result: Dict[str, Any] = {
        "rp_id_hash": rp_id_hash,
        "flags": flags,
        "user_present": bool(flags & 0x01),
        "user_verified": bool(flags & 0x04),
        "attested_cred_data_included": bool(flags & 0x40),
        "sign_count": sign_count,
    }

    if result["attested_cred_data_included"]:
        if len(auth_data) < 55:
            raise ValueError("Attested credential data flag set but buffer is truncated.")
        cred_id_len = struct.unpack(">H", auth_data[53:55])[0]
        cred_id_start = 55
        cred_id_end = cred_id_start + cred_id_len
        if cred_id_end > len(auth_data):
            raise ValueError("Credential ID length exceeds authenticatorData buffer.")
        result["credential_id_bytes"] = auth_data[cred_id_start:cred_id_end]
        cose_map, _ = _cbor_decode(auth_data, cred_id_end)
        if not isinstance(cose_map, dict):
            raise ValueError("Decoded COSE public key is not a CBOR map.")
        result["cose_key"] = cose_map

    return result


class WebAuthnService:
    """
    Server-side WebAuthn (FIDO2) challenge manager and cryptographic verifier.
    Challenges are stored in-memory with single-use consumption and 5-minute TTL.
    """

    _challenges: Dict[str, Dict[str, Any]] = {}

    @classmethod
    def _prune_expired(cls) -> None:
        now = time.time()
        expired = [k for k, v in cls._challenges.items() if now > v["expires_at"]]
        for k in expired:
            cls._challenges.pop(k, None)

    @classmethod
    def resolve_rp_id_and_origin(cls, origin_header: Optional[str], host_header: Optional[str]) -> Tuple[str, Optional[str]]:
        """Derives RP ID (hostname without port) from request Origin or Host headers."""
        if origin_header:
            parsed = urlparse(origin_header)
            if parsed.hostname:
                return parsed.hostname.lower(), f"{parsed.scheme}://{parsed.netloc}".lower()
        if host_header:
            host_only = host_header.split(":")[0].strip().lower()
            if host_only:
                return host_only, None
        return "localhost", None

    @classmethod
    def create_challenge(cls, flow: str, user_id: str, rp_id: str, expected_origin: Optional[str]) -> str:
        cls._prune_expired()
        challenge = b64url_encode(secrets.token_bytes(32))
        key = f"{flow}:{user_id}:{challenge}"
        cls._challenges[key] = {
            "flow": flow,
            "user_id": user_id,
            "challenge": challenge,
            "rp_id": rp_id,
            "expected_origin": expected_origin,
            "expires_at": time.time() + CHALLENGE_TTL_SECONDS,
        }
        return challenge

    @classmethod
    def consume_challenge(cls, flow: str, user_id: str, challenge: str) -> Dict[str, Any]:
        cls._prune_expired()
        key = f"{flow}:{user_id}:{challenge}"
        record = cls._challenges.pop(key, None)
        if not record:
            raise ValueError("Biometric challenge is missing, expired, or already used. Please try again.")
        if time.time() > record["expires_at"]:
            raise ValueError("Biometric challenge has expired. Please try again.")
        return record

    @classmethod
    def _verify_client_data(
        cls,
        client_data_b64: str,
        expected_type: str,
        flow: str,
        user_id: str,
        request_origin: Optional[str],
    ) -> Tuple[bytes, Dict[str, Any]]:
        client_data_bytes = b64url_decode(client_data_b64)
        try:
            client_data = json.loads(client_data_bytes.decode("utf-8"))
        except Exception as exc:
            raise ValueError("Malformed clientDataJSON payload.") from exc

        if client_data.get("type") != expected_type:
            raise ValueError(f"Unexpected WebAuthn ceremony type: {client_data.get('type')}")

        challenge = client_data.get("challenge")
        if not isinstance(challenge, str) or not challenge:
            raise ValueError("Missing WebAuthn challenge in clientDataJSON.")

        record = cls.consume_challenge(flow, user_id, challenge)
        if not hmac.compare_digest(challenge, record["challenge"]):
            raise ValueError("Challenge mismatch.")

        origin = (client_data.get("origin") or "").strip().lower()
        if not origin:
            raise ValueError("Missing origin in clientDataJSON.")

        parsed_origin = urlparse(origin)
        expected_rp_id = record["rp_id"]
        # Origin hostname must match or be a valid subdomain of RP ID
        origin_host = (parsed_origin.hostname or "").lower()
        if origin_host != expected_rp_id and not origin_host.endswith(f".{expected_rp_id}"):
            raise ValueError(f"Origin hostname '{origin_host}' does not match RP ID '{expected_rp_id}'.")

        expected_origin = record.get("expected_origin") or request_origin
        if expected_origin and origin != expected_origin.lower():
            raise ValueError(f"Origin '{origin}' does not match expected origin '{expected_origin}'.")

        return client_data_bytes, record

    @classmethod
    def verify_registration(
        cls,
        user_id: str,
        credential_id: str,
        client_data_b64: str,
        attestation_object_b64: Optional[str] = None,
        public_key_spki_b64: Optional[str] = None,
        public_key_alg: Optional[int] = None,
        request_origin: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Verifies WebAuthn registration response and returns normalized credential metadata
        (credential_id, public_key_pem, algorithm, sign_count).
        """
        _, record = cls._verify_client_data(
            client_data_b64=client_data_b64,
            expected_type="webauthn.create",
            flow="register",
            user_id=user_id,
            request_origin=request_origin,
        )

        expected_rp_hash = hashlib.sha256(record["rp_id"].encode("utf-8")).digest()
        sign_count = 0
        public_key_pem: Optional[str] = None
        algorithm: Optional[int] = None

        if attestation_object_b64:
            att_bytes = b64url_decode(attestation_object_b64)
            att_obj, _ = _cbor_decode(att_bytes, 0)
            if not isinstance(att_obj, dict) or "authData" not in att_obj:
                raise ValueError("Invalid WebAuthn attestationObject.")
            auth_data = att_obj["authData"]
            if not isinstance(auth_data, (bytes, bytearray)):
                raise ValueError("Invalid authData inside attestationObject.")

            parsed_auth = parse_authenticator_data(bytes(auth_data))
            if not hmac.compare_digest(parsed_auth["rp_id_hash"], expected_rp_hash):
                raise ValueError("RP ID hash mismatch in attestation authenticatorData.")
            if not parsed_auth["user_present"]:
                raise ValueError("Authenticator did not confirm user presence.")
            sign_count = parsed_auth["sign_count"]

            if "credential_id_bytes" in parsed_auth:
                att_cred_id = b64url_encode(parsed_auth["credential_id_bytes"])
                if not hmac.compare_digest(att_cred_id, credential_id):
                    raise ValueError("Credential ID does not match attested credential data.")

            if "cose_key" in parsed_auth:
                public_key_pem, algorithm = _cose_key_to_public_key_pem(parsed_auth["cose_key"])

        if public_key_pem is None and public_key_spki_b64:
            spki_bytes = b64url_decode(public_key_spki_b64)
            public_key_pem, algorithm = _spki_der_to_public_key_pem(spki_bytes, public_key_alg)

        if not public_key_pem or algorithm is None:
            raise ValueError("Could not extract a valid ES256 or RS256 public key from authenticator response.")

        return {
            "credential_id": credential_id,
            "public_key_pem": public_key_pem,
            "algorithm": algorithm,
            "sign_count": sign_count,
        }

    @classmethod
    def verify_authentication(
        cls,
        user_id: str,
        stored_public_key_pem: str,
        stored_algorithm: int,
        stored_sign_count: int,
        client_data_b64: str,
        authenticator_data_b64: str,
        signature_b64: str,
        request_origin: Optional[str] = None,
    ) -> int:
        """
        Cryptographically verifies a WebAuthn assertion signature over
        authenticatorData || SHA-256(clientDataJSON) and returns the updated sign_count.
        """
        client_data_bytes, record = cls._verify_client_data(
            client_data_b64=client_data_b64,
            expected_type="webauthn.get",
            flow="login",
            user_id=user_id,
            request_origin=request_origin,
        )

        auth_data_bytes = b64url_decode(authenticator_data_b64)
        parsed_auth = parse_authenticator_data(auth_data_bytes)

        expected_rp_hash = hashlib.sha256(record["rp_id"].encode("utf-8")).digest()
        if not hmac.compare_digest(parsed_auth["rp_id_hash"], expected_rp_hash):
            raise ValueError("RP ID hash mismatch in authentication assertion.")
        if not parsed_auth["user_present"]:
            raise ValueError("User presence flag was not verified by authenticator.")

        new_sign_count = parsed_auth["sign_count"]
        if stored_sign_count > 0 and new_sign_count > 0 and new_sign_count <= stored_sign_count:
            raise ValueError("Authenticator sign counter did not advance (potential cloned credential).")

        client_data_hash = hashlib.sha256(client_data_bytes).digest()
        signed_payload = auth_data_bytes + client_data_hash
        signature_bytes = b64url_decode(signature_b64)

        public_key = serialization.load_pem_public_key(stored_public_key_pem.encode("ascii"))
        try:
            if stored_algorithm == -7 and isinstance(public_key, ec.EllipticCurvePublicKey):
                public_key.verify(signature_bytes, signed_payload, ec.ECDSA(hashes.SHA256()))
            elif stored_algorithm == -257 and isinstance(public_key, rsa.RSAPublicKey):
                public_key.verify(signature_bytes, signed_payload, padding.PKCS1v15(), hashes.SHA256())
            else:
                raise ValueError("Stored credential algorithm mismatch.")
        except InvalidSignature as exc:
            raise ValueError("Biometric signature verification failed.") from exc

        return max(new_sign_count, stored_sign_count)
