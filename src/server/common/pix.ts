/** BR Code (Pix copia e cola) gerado localmente a partir da chave do clube. */

function field(id: string, value: string): string {
  return `${id}${String(value.length).padStart(2, '0')}${value}`;
}

export function crc16(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function clean(value: string, max: number): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .trim()
    .toUpperCase()
    .slice(0, max);
}

export interface PixInput {
  key: string;
  receiverName: string;
  receiverCity: string;
  amountCents: number;
  txid: string;
}

export function pixPayload(input: PixInput): string {
  const merchant = field('00', 'BR.GOV.BCB.PIX') + field('01', input.key);
  const amount = (input.amountCents / 100).toFixed(2);
  const txid = input.txid.replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || 'RALBIS';
  const body =
    field('00', '01') +
    field('26', merchant) +
    field('52', '0000') +
    field('53', '986') +
    field('54', amount) +
    field('58', 'BR') +
    field('59', clean(input.receiverName, 25) || 'RALBIS') +
    field('60', clean(input.receiverCity, 15) || 'BRASIL') +
    field('62', field('05', txid)) +
    '6304';
  return body + crc16(body);
}
