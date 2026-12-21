import type { ReactNode } from 'react';
import { Toaster, toast } from 'sonner';
import { useKitTheme } from './theme';

export function ToastProvider({ children }: { children: ReactNode }) {
  const { config } = useKitTheme();
  return (
    <>
      {children}
      <Toaster
        position="bottom-right"
        theme={config.mode}
        richColors
        closeButton
        toastOptions={{
          style: {
            borderRadius: 'var(--radius-md)',
            fontFamily: '"Plus Jakarta Sans", sans-serif',
          },
        }}
      />
    </>
  );
}

export function useToast() {
  return {
    notify: (message: string) => toast.success(message),
    info: (message: string) => toast.info(message),
    error: (message: string) => toast.error(message),
  };
}
