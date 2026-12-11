import { expect, test } from 'vitest';
import {
  userCreateFailureMessage,
  userCreateMessages,
  userCreateValidationMessage,
} from './user-create.ts';

test('user:create reports each expected cause without exposing credentials', () => {
  expect(userCreateMessages).toEqual({
    invalidName:
      'Nom invalide : utilisez entre 1 et 64 caractères sans caractères de contrôle.',
    shortPassword: 'Mot de passe trop court : 12 caractères minimum.',
    usedName: 'Ce nom est déjà utilisé. Choisissez un autre nom.',
    database:
      'Base de données inaccessible. Vérifiez son chemin et ses droits.',
  });
  expect(userCreateValidationMessage('', 'a-long-password')).toBe(
    userCreateMessages.invalidName,
  );
  expect(userCreateValidationMessage('reader', 'short')).toBe(
    userCreateMessages.shortPassword,
  );
  expect(userCreateValidationMessage('reader', 'long-password-12')).toBe(
    undefined,
  );
  const duplicate = Object.assign(new Error('duplicate'), {
    code: 'SQLITE_CONSTRAINT_UNIQUE',
  });
  expect(userCreateFailureMessage(duplicate)).toBe(userCreateMessages.usedName);
  expect(userCreateFailureMessage(new Error('database is offline'))).toBe(
    userCreateMessages.database,
  );
  expect(Object.values(userCreateMessages).join(' ')).not.toContain('password');
});
