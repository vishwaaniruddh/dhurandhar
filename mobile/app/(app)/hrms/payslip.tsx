import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Share2, ArrowLeft } from 'lucide-react-native';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { Card, Badge, Button } from '../../../src/components/ui/Primitives';
import {
  MONTH_NAMES,
  formatMoneyExact,
  getStatusTone,
  numberToWordsINR,
} from '../../../src/constants/hrms';
import { shareTextOrCopy } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

export default function HRMSPrintablePayslipScreen() {
  const { t: _t } = useI18n();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const { user } = useAuth();
  const { colors } = useTheme();
  const currency = user?.currency_symbol || '₹';

  const [slip, setSlip] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) {
      setLoading(false);
      return;
    }
    setLoading(true);
    apiFetch(`/hrms/payroll?id=${id}`)
      .then((res) => {
        if (res.success && res.data) setSlip(res.data);
      })
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.bg }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!slip) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: 20 }}>
        <Card style={{ alignItems: 'center', gap: 12 }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: colors.text }}>{_t("Payslip Not Found")}</Text>
          <Button title={_t("Back to Payroll")} onPress={() => router.replace('/(app)/hrms/payroll' as any)} />
        </Card>
      </View>
    );
  }

  const items: any[] = Array.isArray(slip.items) ? slip.items : [];
  const earnings = items.filter((i) => i.type === 'Earning');
  const deductions = items.filter((i) => i.type === 'Deduction');
  const maskedAccount = slip.account_number
    ? `XXXX${String(slip.account_number).slice(-4)}`
    : '—';

  const handleShare = () => {
    const summary = [
      `PAYSLIP STATEMENT — ${user?.tenant_name || 'Organization'}`,
      `Ref: #PAY-${slip.year}-${String(slip.month).padStart(2, '0')}-${slip.id}`,
      `Employee: ${slip.employee_name} (${slip.emp_code})`,
      `Department: ${slip.department_name || '—'} | Role: ${slip.designation_name || '—'}`,
      `Bank: ${slip.bank_name || '—'} (${maskedAccount}) | PAN: ${slip.pan_number || '—'}`,
      `Gross: ${formatMoneyExact(slip.gross_salary, currency)} | Deductions: ${formatMoneyExact(slip.total_deductions, currency)}`,
      `NET PAYABLE: ${formatMoneyExact(slip.net_salary, currency)} (${numberToWordsINR(Number(slip.net_salary || 0))})`,
    ].join('\n');
    shareTextOrCopy(`Payslip_${slip.emp_code}_${slip.month}_${slip.year}`, summary);
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 36 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Button
          title={_t("Back")}
          variant="outline"
          style={{ height: 34, paddingHorizontal: 10 }}
          icon={<ArrowLeft size={14} color={colors.text} />}
          onPress={() => router.back()}
        />
        <Button
          title={_t("Share / Copy A4 Statement")}
          style={{ height: 34, paddingHorizontal: 12 }}
          icon={<Share2 size={14} color={colors.primaryText} />}
          onPress={handleShare}
        />
      </View>

      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>
              {user?.tenant_name || 'SAR Software Solutions'}
            </Text>
            <Text style={{ fontSize: 12, color: colors.textMuted }}>
              {_t("Official Salary Payslip •")} {MONTH_NAMES[(slip.month || 1) - 1]} {slip.year}
            </Text>
            <Text style={{ fontSize: 11, color: colors.textSubtle }}>
              {_t("Slip Ref: #PAY-")}{slip.year}-{String(slip.month || 1).padStart(2, '0')}-{slip.id}
            </Text>
          </View>
          <Badge label={slip.status || 'Processed'} tone={getStatusTone(slip.status)} />
        </View>

        <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 10, gap: 4 }}>
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
            {slip.employee_name} ({slip.emp_code})
          </Text>
          <Text style={{ fontSize: 12, color: colors.textMuted }}>
            {slip.designation_name || 'Staff'} • {slip.department_name || 'Operations'}
          </Text>
          <Text style={{ fontSize: 12, color: colors.textMuted }}>
            {_t("Joined:")} {slip.date_of_joining || '—'} {_t("• Email:")} {slip.email || '—'}
          </Text>
          <Text style={{ fontSize: 12, color: colors.textMuted }}>
            {_t("Bank:")} {slip.bank_name || '—'} ({maskedAccount}) • IFSC: {slip.ifsc_code || '—'} {_t("• PAN:")} {slip.pan_number || '—'}
          </Text>
          {Number(slip.total_days || 0) > 0 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
              <Badge label={`${Number(slip.paid_days || 0)}/${Number(slip.total_days || 0)} ${_t("Paid Days")}`} tone="info" />
              <Badge label={`P:${Number(slip.present_days || 0)} · PL:${Number(slip.paid_leave_days || 0)} · Hol:${Number(slip.holiday_days || 0)}`} tone="neutral" />
              {Number(slip.lop_days || 0) > 0 ? (
                <Badge label={`${_t("LOP:")} ${Number(slip.lop_days)}d (-${formatMoneyExact(slip.lop_deduction, currency)})`} tone="danger" />
              ) : null}
            </View>
          ) : null}
        </View>
      </Card>

      <Card style={{ gap: 6 }}>
        <Text style={{ fontSize: 12, fontWeight: '800', color: colors.success }}>{_t("EARNINGS STATEMENT")}</Text>
        {earnings.length > 0 ? (
          earnings.map((e, i) => (
            <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 12, color: colors.text }}>{e.component_name || e.name}</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                {formatMoneyExact(e.amount, currency)}
              </Text>
            </View>
          ))
        ) : (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 12, color: colors.text }}>{_t("Gross Earnings")}</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
              {formatMoneyExact(slip.gross_salary, currency)}
            </Text>
          </View>
        )}
        {Number(slip.overtime_pay || 0) > 0 ? (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 12, color: colors.text }}>{_t("Overtime Pay (")}{slip.overtime_hours || 0}h)</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
              {formatMoneyExact(slip.overtime_pay, currency)}
            </Text>
          </View>
        ) : null}
      </Card>

      <Card style={{ gap: 6 }}>
        <Text style={{ fontSize: 12, fontWeight: '800', color: colors.danger }}>{_t("DEDUCTIONS STATEMENT")}</Text>
        {deductions.length > 0 ? (
          deductions.map((d, i) => (
            <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <Text style={{ fontSize: 12, color: colors.text }}>{d.component_name || d.name}</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.danger }}>
                -{formatMoneyExact(d.amount, currency)}
              </Text>
            </View>
          ))
        ) : (
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ fontSize: 12, color: colors.text }}>{_t("Total Deductions")}</Text>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.danger }}>
              -{formatMoneyExact(slip.total_deductions, currency)}
            </Text>
          </View>
        )}
      </Card>

      <Card style={{ backgroundColor: colors.successBg, gap: 4 }}>
        <Text style={{ fontSize: 15, fontWeight: '800', color: colors.success }}>
          {_t("NET SALARY PAYABLE:")} {formatMoneyExact(slip.net_salary, currency)}
        </Text>
        <Text style={{ fontSize: 12, color: colors.textMuted }}>
          {_t("In Words:")} {numberToWordsINR(Number(slip.net_salary || 0))}
        </Text>
        <Text style={{ fontSize: 10, color: colors.textSubtle, marginTop: 6 }}>
          {_t("Computer-generated payslip — Authorized Signatory not required.")}
        </Text>
      </Card>
    </ScrollView>
  );
}
