import { Component, useEffect, useState } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
import { ArrowsClockwise, WarningOctagon, WifiSlash } from '@phosphor-icons/react';
import { Button } from './Button';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Terjadi kesalahan runtime yang tidak terduga.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div
        className="flex min-h-dvh items-center justify-center p-6"
        style={{ backgroundColor: 'var(--bg-canvas)' }}
      >
        <div className="kit-card max-w-md p-7 text-center">
          <span
            className="mx-auto flex h-12 w-12 items-center justify-center"
            style={{
              borderRadius: 'var(--radius-md)',
              backgroundColor: 'var(--status-danger-soft)',
              color: 'var(--status-danger)',
            }}
          >
            <WarningOctagon size={24} weight="regular" />
          </span>
          <h1
            className="font-display mt-4 text-lg font-bold"
            style={{ color: 'var(--ink-primary)' }}
          >
            Terjadi Kesalahan Tampilan
          </h1>
          <p
            className="mt-1.5 text-xs leading-relaxed"
            style={{ color: 'var(--ink-secondary)' }}
          >
            Aplikasi mengalami gangguan saat merender komponen. Data Anda di server tetap aman.
          </p>
          {this.state.message && (
            <pre
              className="font-mono-num mt-4 overflow-x-auto p-3 text-left text-[11px]"
              style={{
                borderRadius: 'var(--radius-sm)',
                backgroundColor: 'var(--bg-subtle)',
                color: 'var(--ink-secondary)',
              }}
            >
              {this.state.message}
            </pre>
          )}
          <div className="mt-5 flex justify-center">
            <Button variant="primary" onClick={this.handleReset}>
              <ArrowsClockwise size={15} weight="regular" />
              <span>Muat Ulang Halaman</span>
            </Button>
          </div>
        </div>
      </div>
    );
  }
}

export function OfflineBanner() {
  const [offline, setOffline] = useState<boolean>(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-1/2 z-[80] flex -translate-x-1/2 items-center gap-2.5 px-4 py-2.5 text-xs font-semibold"
      style={{
        borderRadius: '9999px',
        backgroundColor: 'var(--status-warn)',
        color: '#ffffff',
        boxShadow: 'var(--shadow-overlay)',
      }}
    >
      <WifiSlash size={16} weight="regular" />
      <span>Koneksi internet terputus. Perubahan mungkin belum tersimpan ke server.</span>
    </div>
  );
}
