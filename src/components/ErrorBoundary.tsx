import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Unexpected application error.' };
  }

  componentDidCatch(error: Error) {
    console.error('FloodGuard AI ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen flex-col items-center justify-center bg-[#060e1a] px-6 text-center text-slate-100">
          <div className="max-w-md rounded-2xl border border-slate-800 bg-[#0b1628] p-8">
            <AlertTriangle className="mx-auto h-10 w-10 text-amber-400" />
            <h1 className="mt-4 font-display text-xl font-bold text-white">Something went wrong</h1>
            <p className="mt-2 text-sm text-slate-400 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-500 px-5 text-sm font-semibold text-slate-950 hover:bg-teal-400"
            >
              <RotateCcw className="h-4 w-4" />
              Reload app
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
