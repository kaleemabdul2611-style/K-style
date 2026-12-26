export type StudioView = 'studio' | 'templates' | 'trainer' | 'roastery' | 'gmail';

export type TemplateCategory =
  | 'Instagram Post'
  | 'Instagram Reel'
  | 'Menu'
  | 'Wedding Card'
  | 'Festival Poster';

export type LayerKind = 'text' | 'rect' | 'circle' | 'image';

export interface CanvasLayer {
  id: string;
  kind: LayerKind;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  opacity: number;
  visible: boolean;
  locked?: boolean;
  // Text properties
  text?: string;
  fontFamily?: string;
  fontSize?: number;
  fontWeight?: number;
  color?: string;
  textAlign?: 'left' | 'center' | 'right';
  letterSpacing?: number;
  // Shape properties
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  borderRadius?: number;
  // Image properties
  src?: string;
}

export type ProductType = 'poster' | 'template' | 'ebook';

export interface EbookChapter {
  id: string;
  title: string;
  content: string;
}

export interface DesignTemplate {
  id: string;
  title: string;
  productType?: ProductType;
  category: TemplateCategory | 'eBook';
  width: number;
  height: number;
  backgroundColor: string;
  backgroundImage?: string;
  previewImage?: string;
  priceInr: number;
  author: string;
  authorUpi?: string;
  description: string;
  layers: CanvasLayer[];
  ebookChapters?: EbookChapter[];
  purchased?: boolean;
  createdAt: string;
}

export interface WaitlistSignup {
  id: string;
  name: string;
  email: string;
  roastPreference: 'Light & Floral' | 'Balanced Medium' | 'Deep Espresso';
  frequency: 'Weekly' | 'Every 2 Weeks' | 'Monthly';
  neighborhood?: string;
  createdAt: string;
}

export interface PurchaseRecord {
  id: string;
  templateId: string;
  templateTitle: string;
  productType?: ProductType;
  amountInr: number;
  method: 'UPI Direct' | 'Razorpay Checkout';
  upiId?: string;
  status: 'paid' | 'pending' | 'refunded';
  reference: string;
  createdAt: string;
}

export interface PayoutSettings {
  accountHolder: string;
  upiId: string;
  bankName: string;
  accountNumber: string;
  ifsc: string;
  defaultMethod: 'UPI Direct' | 'Razorpay + Bank';
  autoSettle: boolean;
  updatedAt?: string;
}

export interface PayoutRecord {
  id: string;
  amountInr: number;
  method: 'UPI Direct' | 'Bank Transfer (IMPS)';
  destination: string;
  status: 'processing' | 'settled';
  reference: string;
  createdAt: string;
}

export interface TrainerTurn {
  id: string;
  role: 'user' | 'barista';
  text: string;
  audioDataUrl?: string;
  pronunciationNotes?: PronunciationNote[];
  timestamp: string;
}

export interface PronunciationNote {
  phrase: string;
  tip: string;
  focus: 'stress' | 'vowel' | 'pacing' | 'clarity';
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  snippet: string;
  subject: string;
  from: string;
  date: string;
}

export interface StudioSessionUser {
  mode: 'google' | 'mobile_otp' | 'guest';
  displayName: string;
  email?: string;
  phone?: string;
  photoURL?: string;
}
