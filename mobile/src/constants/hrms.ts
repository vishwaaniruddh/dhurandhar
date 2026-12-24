export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalMonthYear(): { month: number; year: number } {
  const now = new Date();
  return { month: now.getMonth() + 1, year: now.getFullYear() };
}

export function formatMoney(val: unknown, symbol = '₹'): string {
  const num = Number(val) || 0;
  return `${symbol}${Math.round(num).toLocaleString()}`;
}

export function formatMoneyExact(val: unknown, symbol = '₹'): string {
  const num = Number(val) || 0;
  return `${symbol}${num.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function numberToWordsINR(num: number): string {
  const n = Math.floor(Math.abs(Number(num) || 0));
  if (n === 0) return 'Zero Rupees Only';

  const a = [
    '',
    'One',
    'Two',
    'Three',
    'Four',
    'Five',
    'Six',
    'Seven',
    'Eight',
    'Nine',
    'Ten',
    'Eleven',
    'Twelve',
    'Thirteen',
    'Fourteen',
    'Fifteen',
    'Sixteen',
    'Seventeen',
    'Eighteen',
    'Nineteen',
  ];
  const b = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

  const twoDigits = (val: number): string => {
    if (val === 0) return '';
    if (val < 20) return a[val];
    return `${b[Math.floor(val / 10)]}${val % 10 ? ` ${a[val % 10]}` : ''}`;
  };

  const crore = Math.floor(n / 10000000);
  const lakh = Math.floor((n % 10000000) / 100000);
  const thousand = Math.floor((n % 100000) / 1000);
  const hundred = Math.floor((n % 1000) / 100);
  const rest = n % 100;

  const parts: string[] = [];
  if (crore) parts.push(`${twoDigits(crore)} Crore`);
  if (lakh) parts.push(`${twoDigits(lakh)} Lakh`);
  if (thousand) parts.push(`${twoDigits(thousand)} Thousand`);
  if (hundred) parts.push(`${a[hundred]} Hundred`);
  if (rest) parts.push(twoDigits(rest));

  return `${parts.join(' ')} Rupees Only`;
}

export const EMPLOYEE_STATUSES = ['Active', 'Probation', 'On Leave', 'Resigned', 'Terminated'] as const;
export const EMPLOYMENT_TYPES = ['Full-time', 'Part-time', 'Contract', 'Intern'] as const;
export const GENDER_OPTIONS = ['Male', 'Female', 'Other'] as const;
export const BLOOD_GROUPS = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'] as const;

export const DOC_CATEGORIES = [
  'ID Proof',
  'PAN Card',
  'Aadhaar Card',
  'Offer Letter',
  'Joining Form',
  'Education',
  'Experience Letter',
  'Other',
] as const;

export const ATTENDANCE_STATUSES = ['Present', 'Late', 'Half-Day', 'Absent', 'On Leave'] as const;
export const OT_STATUSES = ['All', 'Pending', 'Approved', 'Paid', 'Rejected'] as const;
export const EXPENSE_STATUSES = ['All', 'Pending', 'Approved', 'Paid', 'Rejected'] as const;
export const EXPENSE_CATEGORIES = [
  'Travel',
  'Mileage',
  'Accommodation',
  'Meals & Per Diem',
  'Client Entertainment',
  'Office Supplies',
  'Internet & Phone',
  'Training & Events',
  'General',
  'Other',
] as const;
export const LEAVE_STATUSES = ['All', 'Pending', 'Approved', 'Rejected'] as const;

export const CANDIDATE_STAGES = [
  'Applied',
  'Screening',
  'Interviewing',
  'Offered',
  'Hired',
  'Rejected',
] as const;

export const CANDIDATE_SOURCES = [
  'Direct',
  'LinkedIn',
  'Referral',
  'Careers Website',
  'Recruitment Agency',
] as const;

export const ASSET_CATEGORIES = ['Laptop', 'Desktop', 'Mobile', 'SIM', 'Printer', 'Other'] as const;
export const ASSET_CONDITIONS = ['New', 'Good', 'Fair', 'Damaged', 'Under Repair'] as const;
export const ASSET_STATUSES = ['Available', 'Assigned', 'Under Repair', 'Scrapped'] as const;

export const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

export function getStatusTone(status?: string): BadgeTone {
  const s = (status || '').toLowerCase();
  if (
    [
      'active',
      'present',
      'approved',
      'paid',
      'completed',
      'hired',
      'available',
      'delivered',
      'online',
      'synced',
      'accepted',
      'cleared',
    ].includes(s)
  ) {
    return 'success';
  }
  if (
    [
      'pending',
      'draft',
      'probation',
      'late',
      'half-day',
      'half day',
      'screening',
      'interviewing',
      'in transit',
      'out for delivery',
      'under repair',
      'dispatched',
      'sent',
      'processed',
      'issued',
    ].includes(s)
  ) {
    return 'warning';
  }
  if (
    [
      'absent',
      'rejected',
      'terminated',
      'resigned',
      'expired',
      'scrapped',
      'returned',
      'offline',
      'cancelled',
      'inactive',
      'damaged',
    ].includes(s)
  ) {
    return 'danger';
  }
  if (['on leave', 'offered', 'assigned', 'in', 'transfer', 'adjustment'].includes(s)) {
    return 'info';
  }
  return 'neutral';
}

export function normalizeCsvKey(key: string): string {
  return String(key || '').toLowerCase().replace(/[\s_-]/g, '');
}

export function parseCsvText(csvText: string): Record<string, string>[] {
  const lines = String(csvText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const splitRow = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = splitRow(lines[0]).map(normalizeCsvKey);
  const rows: Record<string, string>[] = [];
  for (let i = 1; i < lines.length; i++) {
    const vals = splitRow(lines[i]);
    if (vals.every((v) => !v)) continue;
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = vals[idx] ?? '';
    });
    rows.push(obj);
  }
  return rows;
}
