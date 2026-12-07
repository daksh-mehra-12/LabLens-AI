import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  friendlyMessage: string;
}

function parseFriendlyError(error: Error): string {
  const raw = error?.message || '';
  try {
    const parsed = JSON.parse(raw) as { error?: string; operationType?: string; path?: string };
    if (parsed && typeof parsed.error === 'string') {
      if (/quota exceeded/i.test(parsed.error)) {
        return 'Your cloud database daily free-tier quota was reached. Quota resets daily at midnight Pacific time.';
      }
      if (/permission|insufficient/i.test(parsed.error)) {
        return 'Cloud sync permission check failed. Please sign out and sign back in with Google to refresh your session.';
      }
      return 'A cloud database sync error occurred. Reloading the workspace will restore a clean state.';
    }
  } catch {
    // not a JSON-formatted Firestore error
  }
  return 'An unexpected error occurred in the workspace. Click Reload to recover safely.';
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, friendlyMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      friendlyMessage: parseFriendlyError(error),
    };
  }

  componentDidCatch(error: Error) {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full flex items-center justify-center bg-[#020712] text-white px-4">
          <div className="max-w-md w-full rounded-2xl bg-[#04111f] border border-cyan-400/30 p-6 text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-400/30 text-amber-300 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="text-lg font-extrabold tracking-tight">Workspace Interrupted</h1>
            <p className="text-xs text-slate-300 leading-relaxed">{this.state.friendlyMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#4ae2d8] to-[#34c9c3] text-[#022028] font-bold text-xs uppercase tracking-wider cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Reload LabLens</span>
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
