import { AsyncLocalStorage } from 'node:async_hooks';

const bankSyncContext = new AsyncLocalStorage<boolean>();
const originalConsoleError = console.error;

console.error = function (...args: unknown[]) {
  if (bankSyncContext.getStore()) return;
  originalConsoleError.apply(console, args);
};

export function suppressActualBankSyncErrors<T>(operation: () => Promise<T>) {
  return bankSyncContext.run(true, operation);
}
