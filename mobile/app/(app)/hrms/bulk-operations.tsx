import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Switch, RefreshControl } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import {
  Upload,
  Download,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  ChevronRight,
  ArrowLeft,
  FileSpreadsheet,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { Card, Badge, Button, KpiCard } from '../../../src/components/ui/Primitives';
import { parseCsvText } from '../../../src/constants/hrms';
import { exportCsvContent, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

function normalizeCsvKey(raw: string): string {
  const k = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const aliases: Record<string, string> = {
    firstname: 'first_name',
    first: 'first_name',
    lastname: 'last_name',
    last: 'last_name',
    email_id: 'email',
    email_address: 'email',
    phone_number: 'phone',
    contact: 'phone',
    contact_no: 'phone',
    joining_date: 'date_of_joining',
    type: 'employment_type',
    bank: 'bank_name',
    account_no: 'account_number',
    ifsc: 'ifsc_code',
    pan: 'pan_number',
    employee: 'emp_code_or_email',
    emp_code: 'emp_code_or_email',
    shift: 'shift_code_or_name',
    assigned_to: 'assigned_to_emp_code_or_email',
  };
  return aliases[k] || k;
}

export default function HRMSBulkOperationsScreen() {
  const { t: _t } = useI18n();
  const router = useRouter();
  const { user } = useAuth();
  const { colors } = useTheme();
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [operations, setOperations] = useState<any[]>([]);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const [rawRows, setRawRows] = useState<any[]>([]);
  const [validation, setValidation] = useState<any>(null);
  const [summary, setSummary] = useState<any>(null);
  const [strictAtomic, setStrictAtomic] = useState(true);
  const [validating, setValidating] = useState(false);
  const [committing, setCommitting] = useState(false);

  const loadCatalog = useCallback(async () => {
    setLoadingCatalog(true);
    try {
      const res = await apiFetch('/hrms/bulk?action=catalog');
      if (res?.success && res.data?.operations) {
        setOperations(res.data.operations);
      }
    } finally {
      setLoadingCatalog(false);
    }
  }, []);

  useEffect(() => {
    if (isAdmin) void loadCatalog();
  }, [isAdmin, loadCatalog]);

  const activeOp = useMemo(
    () => operations.find((o) => o.key === activeKey) || null,
    [operations, activeKey]
  );

  if (!isAdmin) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: 20 }}>
        <Card style={{ alignItems: 'center', gap: 12, paddingVertical: 28 }}>
          <ShieldAlert size={36} color={colors.warning} />
          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t('Restricted Access')}</Text>
          <Text style={{ fontSize: 13, color: colors.textMuted, textAlign: 'center' }}>
            {_t('HRMS Bulk Operations are restricted to Admins & Managers.')}
          </Text>
          <Button title={_t('Back to HR Dashboard')} onPress={() => router.replace('/(app)/hrms' as any)} />
        </Card>
      </View>
    );
  }

  const handleDownloadTemplate = async () => {
    if (!activeOp) return;
    const esc = (v: any) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const csv = [
      (activeOp.columns || []).map(esc).join(','),
      (activeOp.sample_row || []).map(esc).join(','),
    ].join('\n');
    await exportCsvContent(`hrms_${activeOp.key}_template.csv`, csv);
  };

  const handlePickFile = async () => {
    if (!activeOp) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/plain', 'text/comma-separated-values', '*/*'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets || !picked.assets[0]) return;
      const text = await fetch(picked.assets[0].uri).then((r) => r.text());
      const rows = parseCsvText(text);
      if (rows.length === 0) {
        notify(_t('Empty File'), _t('No rows detected in CSV file.'));
        return;
      }

      const normalized = rows.map((r, idx) => {
        const obj: Record<string, any> = { _rowNum: idx + 2 };
        Object.keys(r).forEach((k) => {
          const nk = normalizeCsvKey(k);
          if (nk) obj[nk] = String(r[k] ?? '').trim();
        });
        return obj;
      });
      setRawRows(normalized);
      setSummary(null);
      setValidating(true);

      const res = await apiFetch(`/hrms/bulk?action=validate&operation=${activeOp.key}`, {
        method: 'POST',
        body: JSON.stringify({ operation: activeOp.key, rows: normalized, strict_atomic: strictAtomic }),
      });
      if (res?.success) {
        setValidation(res);
      } else {
        notify(_t('Validation Error'), res?.error || _t('Server rejected upload.'));
      }
    } catch {
      notify(_t('Error'), _t('Could not read CSV file. Use CSV format on mobile or .xlsx on Web.'));
    } finally {
      setValidating(false);
    }
  };

  const handleCommit = async () => {
    if (!activeOp || rawRows.length === 0) return;
    setCommitting(true);
    try {
      const res = await apiFetch(`/hrms/bulk?action=commit&operation=${activeOp.key}`, {
        method: 'POST',
        body: JSON.stringify({ operation: activeOp.key, rows: rawRows, strict_atomic: strictAtomic }),
      });
      if (res?.success) {
        setSummary(res);
        setValidation(res);
        setRawRows([]);
        notify(_t('Completed'), res.message || _t('Bulk operation applied.'));
      } else {
        if (res?.rows) setValidation(res);
        notify(_t('Blocked'), res?.error || _t('Fix errors before committing.'));
      }
    } finally {
      setCommitting(false);
    }
  };

  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 36 }}
      refreshControl={<RefreshControl refreshing={loadingCatalog} onRefresh={loadCatalog} />}
    >
      {!activeOp ? (
        <>
          <View style={{ gap: 4 }}>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text }}>{_t('HRMS Bulk Operations')}</Text>
            <Text style={{ fontSize: 12, color: colors.textMuted }}>
              {_t('Strict template validation & batch import across every HRMS module')}
            </Text>
          </View>

          {operations.map((op) => (
            <TouchableOpacity
              key={op.key}
              activeOpacity={0.85}
              onPress={() => {
                setActiveKey(op.key);
                setRawRows([]);
                setValidation(null);
                setSummary(null);
              }}
            >
              <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 }}>
                <View style={{ width: 38, height: 38, borderRadius: 10, backgroundColor: colors.accentBg, alignItems: 'center', justifyContent: 'center' }}>
                  <FileSpreadsheet size={18} color={colors.accent} />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{_t(op.title)}</Text>
                  </View>
                  <Text style={{ fontSize: 11.5, color: colors.textMuted }} numberOfLines={2}>
                    {op.module} · {_t(op.description)}
                  </Text>
                </View>
                <ChevronRight size={16} color={colors.textSubtle} />
              </Card>
            </TouchableOpacity>
          ))}
        </>
      ) : (
        <>
          <TouchableOpacity
            onPress={() => {
              setActiveKey(null);
              setRawRows([]);
              setValidation(null);
              setSummary(null);
            }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
          >
            <ArrowLeft size={16} color={colors.accent} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.accent }}>{_t('All Bulk Operations')}</Text>
          </TouchableOpacity>

          <Card style={{ gap: 8 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text, flex: 1 }}>{_t(activeOp.title)}</Text>
              <Badge label={activeOp.module} tone="info" />
            </View>
            <Text style={{ fontSize: 12, color: colors.textMuted }}>{_t(activeOp.description)}</Text>
            <View style={{ gap: 4, paddingTop: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={14} color={colors.accent} />
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: colors.text }}>{_t('Strict Checks')}</Text>
              </View>
              {(activeOp.strict_rules || []).map((rule: string, i: number) => (
                <Text key={i} style={{ fontSize: 11, color: colors.textMuted }}>• {rule}</Text>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, paddingTop: 4 }}>
              <Button title={_t('CSV Template')} variant="outline" style={{ flex: 1 }} icon={<Download size={14} color={colors.text} />} onPress={handleDownloadTemplate} />
              <Button title={validating ? _t('Validating...') : _t('Pick CSV')} loading={validating} style={{ flex: 1 }} icon={<Upload size={14} color={colors.primaryText} />} onPress={handlePickFile} />
            </View>
          </Card>

          {validation ? (
            <>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <KpiCard label={_t('Rows')} value={validation.total_rows || 0} />
                <KpiCard label={_t('Valid')} value={validation.valid_count || 0} />
                <KpiCard label={_t('Errors')} value={validation.error_count || 0} />
              </View>

              {rawRows.length > 0 ? (
                <Card style={{ gap: 10 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text, flex: 1 }}>{_t('Strict All-or-Nothing Mode')}</Text>
                    <Switch value={strictAtomic} onValueChange={setStrictAtomic} />
                  </View>
                  <Button
                    title={
                      strictAtomic && (validation.error_count || 0) > 0
                        ? _t('Fix Errors Before Commit')
                        : `Commit ${validation.valid_count || 0} Valid Row(s)`
                    }
                    loading={committing}
                    disabled={(validation.valid_count || 0) === 0 || (strictAtomic && (validation.error_count || 0) > 0)}
                    icon={<CheckCircle2 size={14} color={colors.primaryText} />}
                    onPress={handleCommit}
                  />
                </Card>
              ) : null}

              {(validation.rows || []).slice(0, 30).map((r: any) => (
                <Card key={r.row_num} accentColor={r.valid ? colors.success : colors.danger} style={{ padding: 11, gap: 4 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text, flex: 1 }}>
                      #{r.row_num} {r.summary}
                    </Text>
                    <Badge label={r.valid ? 'VALID' : 'ERROR'} tone={r.valid ? 'success' : 'danger'} />
                  </View>
                  {r.errors?.length > 0 ? (
                    <Text style={{ fontSize: 11, color: colors.danger }}>{r.errors.join(' · ')}</Text>
                  ) : null}
                </Card>
              ))}
            </>
          ) : null}

          {summary ? (
            <Card style={{ backgroundColor: colors.successBg, gap: 4 }}>
              <Text style={{ fontSize: 13, fontWeight: '800', color: colors.success }}>{summary.message}</Text>
            </Card>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}
