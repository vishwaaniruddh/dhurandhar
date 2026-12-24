// Shared Attendance Source & Audit Trail formatting helpers

export function normalizeTimeHHMM(val) {
  const s = String(val ?? '').trim();
  if (!s || s === '--:--' || s === '--:-- --') return '';
  return s.slice(0, 5);
}

export function isUnpunchedAttendance(entry) {
  if (!entry || !entry.status) return false;
  const st = String(entry.status).trim();
  if (!['Present', 'Late', 'Half-Day', 'Half Day'].includes(st)) return false;
  return !normalizeTimeHHMM(entry.clock_in);
}

export function formatAuditTimestamp(ts) {
  const raw = String(ts ?? '').trim();
  if (!raw) return '';
  const iso = raw.includes('T') ? raw : raw.replace(' ', 'T');
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString([], {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

const SOURCE_META_MAP = {
  mobile_app: {
    label: 'Mobile App',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
  },
  web_self_punch: {
    label: 'Web Self-Punch',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800',
  },
  mobile_roster: {
    label: 'Mobile Roster',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  },
  web_roster: {
    label: 'Web Roster',
    badgeClass: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  },
  excel_import: {
    label: 'Excel Import',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800',
  },
  biometric_sync: {
    label: 'Biometric',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  },
  biometric_sim: {
    label: 'Bio Sim',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  regularization: {
    label: 'Regularized',
    badgeClass: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800',
  },
  notification_validate: {
    label: 'Alert Validate',
    badgeClass: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/40 dark:text-orange-300 dark:border-orange-800',
  },
};

export function getAttendanceSourceMeta(entry) {
  if (!entry || !entry.status) return null;
  const srcKey = String(entry.source ?? '').trim().toLowerCase();
  if (srcKey && SOURCE_META_MAP[srcKey]) {
    return SOURCE_META_MAP[srcKey];
  }

  // Fallback inference for pre-audit historical rows
  const remarks = String(entry.remarks ?? '').toLowerCase();
  if (remarks.includes('self clock-in') || remarks.includes('self clock-out')) {
    return {
      label: 'Self Punch',
      badgeClass: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
    };
  }
  if (remarks.includes('biometric')) {
    return SOURCE_META_MAP.biometric_sync;
  }
  if (remarks.includes('validated as')) {
    return SOURCE_META_MAP.notification_validate;
  }
  if (remarks.includes('[regularization') || remarks.includes('[on-duty')) {
    return SOURCE_META_MAP.regularization;
  }
  if (remarks.includes('imported via excel')) {
    return SOURCE_META_MAP.excel_import;
  }
  return {
    label: 'Manual / Legacy',
    badgeClass: 'bg-neutral-100 text-neutral-700 border-neutral-200 dark:bg-neutral-800 dark:text-neutral-300 dark:border-neutral-700',
  };
}
