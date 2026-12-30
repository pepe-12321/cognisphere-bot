import { describe, expect, it } from 'vitest';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  decryptRemoteApprovalJson,
  encryptRemoteApprovalJson,
  generateRemoteApprovalKey,
} from './remoteApproval';

describe('remoteApproval · cifrado E2EE', () => {
  it('codifica y decodifica base64url sin relleno', () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 251, 255]);
    const encoded = bytesToBase64Url(bytes);
    expect(encoded).not.toMatch(/[+/=]/);
    expect(Array.from(base64UrlToBytes(encoded))).toEqual(Array.from(bytes));
  });

  it('cifra y descifra la decisión con AES-GCM y clave en el fragmento', async () => {
    const key = generateRemoteApprovalKey();
    const cipher = await encryptRemoteApprovalJson({ decision: 'approved', at: 1 }, key);
    const parsed = await decryptRemoteApprovalJson<{ decision: string; at: number }>(cipher, key);
    expect(parsed.decision).toBe('approved');
    expect(parsed.at).toBe(1);
    expect(cipher).not.toContain('approved');
  });

  it('rechaza claves incorrectas o contenido manipulado', async () => {
    const key = generateRemoteApprovalKey();
    const other = generateRemoteApprovalKey();
    const cipher = await encryptRemoteApprovalJson({ decision: 'rejected' }, key);
    await expect(decryptRemoteApprovalJson(cipher, other)).rejects.toBeTruthy();
    await expect(decryptRemoteApprovalJson('malformado', key)).rejects.toBeTruthy();
    await expect(decryptRemoteApprovalJson(`${cipher.slice(0, -2)}xx`, key)).rejects.toBeTruthy();
  });
});
