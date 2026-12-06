export function maskSensitiveText(text: string): string {
  return text
    .replace(/\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]){11,30}\b/gi, '[IBAN masqué]')
    .replace(/(?<!\d)(?:\d[ -]?){12,}\d(?!\d)/g, '[numéro masqué]')
    .replace(
      /\b[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\b/gi,
      '[identifiant masqué]',
    )
    .replace(
      /\b(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,}\b/g,
      '[identifiant masqué]',
    );
}
