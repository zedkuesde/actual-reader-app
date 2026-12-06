import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => vi.restoreAllMocks());

test('suppresses only console errors in the async bank sync context', async () => {
  const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.resetModules();
  const { suppressActualBankSyncErrors } = await import(
    './bank-sync-log-isolation.ts'
  );

  await suppressActualBankSyncErrors(async () => {
    await Promise.resolve();
    console.error('[Exception]', new Error('sensitive account name'));
  });
  expect(error).not.toHaveBeenCalled();

  console.error('unrelated error');
  expect(error).toHaveBeenCalledWith('unrelated error');
});
