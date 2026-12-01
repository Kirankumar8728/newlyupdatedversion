import fs from 'fs';
import path from 'path';

export interface PaymentSettings {
  paymentMethodLabel: string;
  upiId: string;
  upiPayeeName: string;
  whatsappNumber: string;
  paymentInstructions: string;
  enabledMethods: string[];
  currencyCode: string;
  currencySymbol: string;
  enableManualUpi: boolean;
  enableCreditsCheckout: boolean;
  enableCashfreeGateway: boolean;
  updatedAt: string;
}

const DATA_DIR = path.join(process.cwd(), '.data');
const PAYMENT_SETTINGS_FILE = path.join(DATA_DIR, 'payment-settings.json');

export const DEFAULT_PAYMENT_SETTINGS: PaymentSettings = {
  paymentMethodLabel: 'UPI QR / Direct UPI',
  upiId: '872808728@ybl',
  upiPayeeName: 'GroupLinks',
  whatsappNumber: '+918328208263',
  paymentInstructions: 'Scan QR or pay via GPay, PhonePe, Paytm, or BHIM, then send your payment receipt on WhatsApp for instant activation.',
  enabledMethods: ['UPI QR Code', 'Direct UPI ID', 'GPay / PhonePe / Paytm / BHIM'],
  currencyCode: 'INR',
  currencySymbol: '₹',
  enableManualUpi: true,
  enableCreditsCheckout: true,
  enableCashfreeGateway: true,
  updatedAt: new Date(0).toISOString(),
};

export function sanitizeWhatsAppDigits(rawNumber: string): string {
  const digits = String(rawNumber || '').replace(/[^0-9]/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits || '918328208263';
}

export function formatWhatsAppDisplay(rawNumber: string): string {
  const trimmed = String(rawNumber || '').trim();
  if (!trimmed) return DEFAULT_PAYMENT_SETTINGS.whatsappNumber;
  if (trimmed.startsWith('+')) return trimmed;
  const digits = sanitizeWhatsAppDigits(trimmed);
  return `+${digits}`;
}

export function getPaymentSettings(): PaymentSettings {
  try {
    if (fs.existsSync(PAYMENT_SETTINGS_FILE)) {
      const raw = fs.readFileSync(PAYMENT_SETTINGS_FILE, 'utf-8');
      const parsed = JSON.parse(raw);
      return {
        paymentMethodLabel: typeof parsed.paymentMethodLabel === 'string' && parsed.paymentMethodLabel.trim()
          ? parsed.paymentMethodLabel.trim()
          : DEFAULT_PAYMENT_SETTINGS.paymentMethodLabel,
        upiId: typeof parsed.upiId === 'string' && parsed.upiId.trim()
          ? parsed.upiId.trim()
          : DEFAULT_PAYMENT_SETTINGS.upiId,
        upiPayeeName: typeof parsed.upiPayeeName === 'string' && parsed.upiPayeeName.trim()
          ? parsed.upiPayeeName.trim()
          : DEFAULT_PAYMENT_SETTINGS.upiPayeeName,
        whatsappNumber: typeof parsed.whatsappNumber === 'string' && parsed.whatsappNumber.trim()
          ? formatWhatsAppDisplay(parsed.whatsappNumber)
          : DEFAULT_PAYMENT_SETTINGS.whatsappNumber,
        paymentInstructions: typeof parsed.paymentInstructions === 'string' && parsed.paymentInstructions.trim()
          ? parsed.paymentInstructions.trim()
          : DEFAULT_PAYMENT_SETTINGS.paymentInstructions,
        enabledMethods: Array.isArray(parsed.enabledMethods) && parsed.enabledMethods.length > 0
          ? parsed.enabledMethods.map((m: unknown) => String(m).trim()).filter(Boolean)
          : DEFAULT_PAYMENT_SETTINGS.enabledMethods,
        currencyCode: typeof parsed.currencyCode === 'string' && parsed.currencyCode.trim()
          ? parsed.currencyCode.trim().toUpperCase().slice(0, 6)
          : DEFAULT_PAYMENT_SETTINGS.currencyCode,
        currencySymbol: typeof parsed.currencySymbol === 'string' && parsed.currencySymbol.trim()
          ? parsed.currencySymbol.trim().slice(0, 4)
          : DEFAULT_PAYMENT_SETTINGS.currencySymbol,
        enableManualUpi: typeof parsed.enableManualUpi === 'boolean'
          ? parsed.enableManualUpi
          : DEFAULT_PAYMENT_SETTINGS.enableManualUpi,
        enableCreditsCheckout: typeof parsed.enableCreditsCheckout === 'boolean'
          ? parsed.enableCreditsCheckout
          : DEFAULT_PAYMENT_SETTINGS.enableCreditsCheckout,
        enableCashfreeGateway: typeof parsed.enableCashfreeGateway === 'boolean'
          ? parsed.enableCashfreeGateway
          : DEFAULT_PAYMENT_SETTINGS.enableCashfreeGateway,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    }
  } catch (err) {
    console.warn('[payment-settings] Failed to read settings, using defaults:', err);
  }
  return { ...DEFAULT_PAYMENT_SETTINGS };
}

export function updatePaymentSettings(partial: Partial<PaymentSettings>): PaymentSettings {
  const current = getPaymentSettings();
  const next: PaymentSettings = {
    paymentMethodLabel: partial.paymentMethodLabel !== undefined
      ? String(partial.paymentMethodLabel).trim().slice(0, 120) || DEFAULT_PAYMENT_SETTINGS.paymentMethodLabel
      : current.paymentMethodLabel,
    upiId: partial.upiId !== undefined
      ? String(partial.upiId).trim().slice(0, 120) || DEFAULT_PAYMENT_SETTINGS.upiId
      : current.upiId,
    upiPayeeName: partial.upiPayeeName !== undefined
      ? String(partial.upiPayeeName).trim().slice(0, 100) || DEFAULT_PAYMENT_SETTINGS.upiPayeeName
      : current.upiPayeeName,
    whatsappNumber: partial.whatsappNumber !== undefined
      ? formatWhatsAppDisplay(String(partial.whatsappNumber).slice(0, 32))
      : current.whatsappNumber,
    paymentInstructions: partial.paymentInstructions !== undefined
      ? String(partial.paymentInstructions).trim().slice(0, 500) || DEFAULT_PAYMENT_SETTINGS.paymentInstructions
      : current.paymentInstructions,
    enabledMethods: Array.isArray(partial.enabledMethods)
      ? partial.enabledMethods.map(m => String(m).trim().slice(0, 60)).filter(Boolean).slice(0, 8)
      : current.enabledMethods,
    currencyCode: partial.currencyCode !== undefined
      ? String(partial.currencyCode).trim().toUpperCase().slice(0, 6) || DEFAULT_PAYMENT_SETTINGS.currencyCode
      : current.currencyCode,
    currencySymbol: partial.currencySymbol !== undefined
      ? String(partial.currencySymbol).trim().slice(0, 4) || DEFAULT_PAYMENT_SETTINGS.currencySymbol
      : current.currencySymbol,
    enableManualUpi: typeof partial.enableManualUpi === 'boolean'
      ? partial.enableManualUpi
      : current.enableManualUpi,
    enableCreditsCheckout: typeof partial.enableCreditsCheckout === 'boolean'
      ? partial.enableCreditsCheckout
      : current.enableCreditsCheckout,
    enableCashfreeGateway: typeof partial.enableCashfreeGateway === 'boolean'
      ? partial.enableCashfreeGateway
      : current.enableCashfreeGateway,
    updatedAt: new Date().toISOString(),
  };

  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const tempFile = `${PAYMENT_SETTINGS_FILE}.tmp.${Date.now()}`;
    fs.writeFileSync(tempFile, JSON.stringify(next, null, 2), 'utf-8');
    fs.renameSync(tempFile, PAYMENT_SETTINGS_FILE);
  } catch (err) {
    console.error('[payment-settings] Failed to save settings:', err);
    throw new Error('Could not persist payment settings to disk');
  }

  return next;
}
