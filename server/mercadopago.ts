import { MercadoPagoConfig, Order, Payment, User } from 'mercadopago';
import crypto from 'node:crypto';
import QRCode from 'qrcode';
import type { PixMode } from '../src/types/bolao.ts';

export interface PixChargeResult {
  mpPaymentId: string;
  pixQrCode: string;
  pixQrCodeBase64: string;
  pixExpiresAt: string;
  pixMode: PixMode;
}

export interface VerifiedMercadoPagoPayment {
  id: string;
  status: string;
  transactionAmount: number;
  externalReference: string;
  payerName: string | null;
  approvedAt: string;
}

/**
 * Identifies the credential + amount a Pix charge was created with (no secret is stored: only a short hash).
 * A stored charge is reused only while this matches, so switching from test to production credentials
 * or changing the participation amount forces a fresh, payable QR code.
 */
export function pixChargeFingerprint(amount: number): string {
  const token = process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim() || 'sandbox';
  return crypto.createHash('sha256').update(`${token}:${amount.toFixed(2)}`).digest('hex').slice(0, 16);
}

function getPaymentClient(): Payment | null {
  const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim();
  if (!accessToken) return null;
  const client = new MercadoPagoConfig({
    accessToken,
    options: { timeout: 10000 },
  });
  return new Payment(client);
}

function buildSandboxEmvPixCode(params: {
  txId: string;
  merchantName: string;
  amount: number;
}): string {
  const formatField = (id: string, value: string) => `${id}${String(value.length).padStart(2, '0')}${value}`;
  const amountStr = params.amount.toFixed(2);
  const cleanName = params.merchantName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9 ]/g, '')
    .slice(0, 25)
    .toUpperCase() || 'BOLAO DA VIRADA';

  const merchantAccountInfo =
    formatField('00', 'br.gov.bcb.pix') +
    formatField('01', 'sandbox-bolao@mercadopago.com');

  const additionalData = formatField('05', params.txId.slice(0, 25));

  const payloadWithoutCrc =
    formatField('00', '01') +
    formatField('26', merchantAccountInfo) +
    formatField('52', '0000') +
    formatField('53', '986') +
    formatField('54', amountStr) +
    formatField('58', 'BR') +
    formatField('59', cleanName) +
    formatField('60', 'SAO PAULO') +
    formatField('62', additionalData) +
    '6304';

  // CRC16-CCITT (0x1021)
  let crc = 0xffff;
  for (let i = 0; i < payloadWithoutCrc.length; i += 1) {
    crc ^= payloadWithoutCrc.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc & 0x8000) !== 0 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xffff;
    }
  }
  return payloadWithoutCrc + crc.toString(16).toUpperCase().padStart(4, '0');
}

/** external_reference of a Pix: phone + pool, so a payment confirms the right participation. */
export function pixReference(phone: string, poolId: number): string {
  return `${phone}-p${poolId}`;
}

/** Parses "<phone>-p<poolId>"; returns null for legacy references (phone only). */
export function parsePixReference(ref: string): { phone: string; poolId: number } | null {
  const match = /^(\d{10,13})-p(\d+)$/.exec(ref.trim());
  return match ? { phone: match[1], poolId: Number(match[2]) } : null;
}

export async function createPixCharge(params: {
  phone: string;
  externalReference: string;
  fullName: string;
  amount: number;
  description: string;
  notificationUrl: string | null;
}): Promise<PixChargeResult> {
  const paymentClient = getPaymentClient();

  if (paymentClient) {
    const parts = params.fullName.trim().split(/\s+/);
    const firstName = parts[0] || 'Participante';
    const lastName = parts.slice(1).join(' ') || 'Bolao';
    const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

    const idempotencyKey = crypto
      .createHash('sha256')
      .update(`${params.externalReference}:${params.amount}:${Math.floor(Date.now() / (1000 * 60 * 15))}`)
      .digest('hex');

    const baseBody = {
      transaction_amount: Number(params.amount.toFixed(2)),
      description: params.description.slice(0, 120),
      payment_method_id: 'pix' as const,
      external_reference: params.externalReference,
      date_of_expiration: expiresAt,
      payer: {
        // Mercado Pago requires a syntactically valid email with a real TLD. Participants don't give an email,
        // so we use a reserved domain (example.com never delivers mail) unless one is configured.
        email: `participante.${params.phone}@${process.env.MERCADO_PAGO_PAYER_EMAIL_DOMAIN?.trim() || 'example.com'}`,
        first_name: firstName,
        last_name: lastName,
      },
    };

    let data;
    if (params.notificationUrl) {
      try {
        data = await paymentClient.create({
          body: {
            ...baseBody,
            notification_url: params.notificationUrl,
          },
          requestOptions: { idempotencyKey },
        });
      } catch {
        // Retry without notification_url so payment creation never fails due to webhook URL restrictions
        const fallbackKey = crypto
          .createHash('sha256')
          .update(`${idempotencyKey}:no-wh`)
          .digest('hex');
        data = await paymentClient.create({
          body: baseBody,
          requestOptions: { idempotencyKey: fallbackKey },
        });
      }
    } else {
      data = await paymentClient.create({
        body: baseBody,
        requestOptions: { idempotencyKey },
      });
    }

    const qrCode = data.point_of_interaction?.transaction_data?.qr_code;
    if (!data.id || !qrCode) {
      throw new Error('Falha ao gerar QR Code Pix no Mercado Pago.');
    }

    let qrBase64 = data.point_of_interaction?.transaction_data?.qr_code_base64 ?? '';
    if (!qrBase64) {
      const dataUrl = await QRCode.toDataURL(qrCode, { margin: 1, width: 280 });
      qrBase64 = dataUrl.replace(/^data:image\/png;base64,/, '');
    }

    return {
      mpPaymentId: String(data.id),
      pixQrCode: qrCode,
      pixQrCodeBase64: qrBase64,
      pixExpiresAt: data.date_of_expiration ?? expiresAt,
      pixMode: 'mercadopago',
    };
  }

  // Sandbox / Preview mode when MERCADO_PAGO_ACCESS_TOKEN is not yet configured in Secrets
  const simId = `SIM-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const qrCode = buildSandboxEmvPixCode({
    txId: simId,
    merchantName: params.description,
    amount: params.amount,
  });
  const dataUrl = await QRCode.toDataURL(qrCode, {
    margin: 1,
    width: 280,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });

  return {
    mpPaymentId: simId,
    pixQrCode: qrCode,
    pixQrCodeBase64: dataUrl.replace(/^data:image\/png;base64,/, ''),
    pixExpiresAt: expiresAt,
    pixMode: 'sandbox',
  };
}

export async function fetchAndVerifyMercadoPagoPayment(paymentId: string): Promise<VerifiedMercadoPagoPayment> {
  const paymentClient = getPaymentClient();
  if (!paymentClient) {
    throw new Error('MERCADO_PAGO_ACCESS_TOKEN não configurado.');
  }

  const cleanId = paymentId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanId) {
    throw new Error('ID de pagamento inválido.');
  }

  const data = await paymentClient.get({ id: cleanId });
  if (!data.id) {
    throw new Error(`Pagamento ${cleanId} não encontrado no Mercado Pago.`);
  }

  const bankPayerName = (
    data.point_of_interaction?.transaction_data as { bank_info?: { payer?: { long_name?: string } } } | undefined
  )?.bank_info?.payer?.long_name;
  const fallbackPayerName = [data.payer?.first_name, data.payer?.last_name].filter(Boolean).join(' ').trim();

  return {
    id: String(data.id),
    status: String(data.status ?? ''),
    transactionAmount: Number(data.transaction_amount ?? 0),
    externalReference: String(data.external_reference ?? ''),
    payerName: bankPayerName || fallbackPayerName || null,
    approvedAt: data.date_approved || new Date().toISOString(),
  };
}

export async function findApprovedPaymentByExternalReference(
  reference: string
): Promise<VerifiedMercadoPagoPayment | null> {
  const paymentClient = getPaymentClient();
  if (!paymentClient) return null;

  const cleanRef = reference.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanRef) return null;

  const searchResult = await paymentClient.search({
    options: {
      external_reference: cleanRef,
      status: 'approved',
      sort: 'date_created',
      criteria: 'desc',
      limit: 5,
    },
  });

  const match = (searchResult.results ?? []).find(
    (item) => item.id !== undefined && item.status === 'approved'
  );
  if (!match?.id) return null;

  return fetchAndVerifyMercadoPagoPayment(String(match.id));
}

export async function fetchAndVerifyMercadoPagoOrder(orderId: string): Promise<VerifiedMercadoPagoPayment> {
  const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim();
  if (!accessToken) {
    throw new Error('MERCADO_PAGO_ACCESS_TOKEN não configurado.');
  }

  const cleanId = orderId.replace(/[^A-Za-z0-9_-]/g, '');
  if (!cleanId) {
    throw new Error('ID de pedido inválido.');
  }

  const client = new MercadoPagoConfig({
    accessToken,
    options: { timeout: 10000 },
  });
  const orderClient = new Order(client);
  const order = await orderClient.get({ id: cleanId });

  if (!order.id) {
    throw new Error(`Pedido ${cleanId} não encontrado no Mercado Pago.`);
  }

  const payments = order.transactions?.payments ?? [];
  const approvedPayment =
    payments.find((p) => p.status === 'approved' || p.status === 'accredited') || payments[0];

  // If order includes a classic payment ID, attempt to enrich with bank payer long_name
  if (approvedPayment?.id) {
    try {
      const paymentDetails = await fetchAndVerifyMercadoPagoPayment(String(approvedPayment.id));
      return {
        ...paymentDetails,
        externalReference: paymentDetails.externalReference || String(order.external_reference ?? ''),
      };
    } catch {
      // Fallback to order fields below if payment ID is order-scoped only
    }
  }

  const orderStatus =
    order.status === 'processed' && (!approvedPayment || approvedPayment.status === 'approved')
      ? 'approved'
      : String(approvedPayment?.status || order.status || '');

  const paidAmount = Number(
    approvedPayment?.paid_amount ??
      order.total_paid_amount ??
      approvedPayment?.amount ??
      order.total_amount ??
      0
  );

  const payerName =
    [order.payer?.first_name, order.payer?.last_name].filter(Boolean).join(' ').trim() || null;

  return {
    id: String(approvedPayment?.id || order.id),
    status: orderStatus,
    transactionAmount: Number.isFinite(paidAmount) ? paidAmount : 0,
    externalReference: String(order.external_reference ?? ''),
    payerName,
    approvedAt: order.last_updated_date || new Date().toISOString(),
  };
}

export async function verifyMercadoPagoCredentials(): Promise<{
  configured: boolean;
  connected: boolean;
  accountId?: string;
  nickname?: string;
  siteId?: string;
  error?: string;
}> {
  const accessToken = process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim();
  if (!accessToken) {
    return {
      configured: false,
      connected: false,
      error: 'MERCADO_PAGO_ACCESS_TOKEN ainda não configurado em Settings → Secrets.',
    };
  }

  try {
    const client = new MercadoPagoConfig({
      accessToken,
      options: { timeout: 8000 },
    });
    const userClient = new User(client);
    const profile = await userClient.get();
    return {
      configured: true,
      connected: true,
      accountId: profile.id ? String(profile.id) : undefined,
      nickname: profile.nickname || undefined,
      siteId: profile.site_id || undefined,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Falha ao autenticar no Mercado Pago.';
    return {
      configured: true,
      connected: false,
      error: message,
    };
  }
}
