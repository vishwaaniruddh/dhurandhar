import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
} from 'react-native';
import {
  ShieldCheck,
  Calculator,
  Download,
  Edit2,
  X,
} from 'lucide-react-native';
import { apiFetch } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { Card, Badge, Button, FieldInput, KeyboardModal } from '../ui/Primitives';
import { formatMoneyExact } from '../../constants/hrms';
import { exportCsvContent, notify } from '../../utils/feedback';
import { useI18n } from '../../i18n/I18nContext';

interface Props {
  isAdmin: boolean;
  month: number;
  year: number;
  currency?: string;
}

const PT_STATES = [
  'Maharashtra',
  'Karnataka',
  'Gujarat',
  'Tamil Nadu',
  'Telangana',
  'West Bengal',
  'Madhya Pradesh',
  'Exempt',
] as const;

export const StatutoryTab: React.FC<Props> = ({
  isAdmin,
  month,
  year,
  currency = '₹',
}) => {
  const { t: _t } = useI18n();
  const { colors } = useTheme();

  const [subTab, setSubTab] = useState<'challans' | 'declarations' | 'calculator' | 'rules'>(
    isAdmin ? 'challans' : 'declarations'
  );
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [settings, setSettings] = useState({
    pf_enabled: true,
    pf_employee_rate: '12',
    pf_employer_rate: '12',
    pf_wage_ceiling: '15000',
    pf_cap_at_ceiling: true,
    esi_enabled: true,
    esi_employee_rate: '0.75',
    esi_employer_rate: '3.25',
    esi_wage_limit: '21000',
    pt_enabled: true,
    pt_state: 'Maharashtra',
    tds_enabled: true,
    default_tax_regime: 'new' as 'new' | 'old',
    financial_year: '2026-27',
  });
  const [ptPresets, setPtPresets] = useState<Record<string, any[]>>({});
  const [declarations, setDeclarations] = useState<any[]>([]);
  const [challanReport, setChallanReport] = useState<{ totals: any; rows: any[] }>({
    totals: {},
    rows: [],
  });

  // Tax Calculator
  const [calcInput, setCalcInput] = useState({
    annual_gross: '1200000',
    sec_80c: '150000',
    sec_80d: '25000',
    hra_exemption_annual: '0',
    emp_pf_annual: '21600',
  });
  const [calcResult, setCalcResult] = useState<any>(null);

  // Edit Declaration Modal
  const [declModal, setDeclModal] = useState<any>(null);
  const [declForm, setDeclForm] = useState({
    employee_id: '',
    employee_name: '',
    tax_regime: 'new' as 'new' | 'old',
    pan_number: '',
    uan_number: '',
    esic_number: '',
    pf_applicable: true,
    esi_applicable: true,
    pt_applicable: true,
    sec_80c: '0',
    sec_80d: '0',
    hra_exemption_annual: '0',
    other_exemptions_annual: '0',
    tds_override_monthly: '',
  });

  const loadStatutory = useCallback(async () => {
    setLoading(true);
    try {
      const [declRes, repRes] = await Promise.all([
        apiFetch(`/hrms/statutory${isAdmin ? '' : '?ess=1'}`).catch(() => null),
        isAdmin
          ? apiFetch(`/hrms/statutory?action=compliance_report&month=${month}&year=${year}`).catch(() => null)
          : Promise.resolve(null),
      ]);

      if (declRes?.success) {
        setDeclarations(Array.isArray(declRes.data) ? declRes.data : []);
        if (declRes.pt_presets) setPtPresets(declRes.pt_presets);
        if (declRes.settings) {
          const s = declRes.settings;
          setSettings({
            pf_enabled: Boolean(Number(s.pf_enabled ?? 1)),
            pf_employee_rate: String(s.pf_employee_rate ?? '12'),
            pf_employer_rate: String(s.pf_employer_rate ?? '12'),
            pf_wage_ceiling: String(s.pf_wage_ceiling ?? '15000'),
            pf_cap_at_ceiling: Boolean(Number(s.pf_cap_at_ceiling ?? 1)),
            esi_enabled: Boolean(Number(s.esi_enabled ?? 1)),
            esi_employee_rate: String(s.esi_employee_rate ?? '0.75'),
            esi_employer_rate: String(s.esi_employer_rate ?? '3.25'),
            esi_wage_limit: String(s.esi_wage_limit ?? '21000'),
            pt_enabled: Boolean(Number(s.pt_enabled ?? 1)),
            pt_state: s.pt_state || 'Maharashtra',
            tds_enabled: Boolean(Number(s.tds_enabled ?? 1)),
            default_tax_regime: s.default_tax_regime === 'old' ? 'old' : 'new',
            financial_year: s.financial_year || '2026-27',
          });
        }
      }
      if (repRes?.success && repRes.data) {
        setChallanReport({
          totals: repRes.data.totals || {},
          rows: Array.isArray(repRes.data.rows) ? repRes.data.rows : [],
        });
      }
    } finally {
      setLoading(false);
    }
  }, [isAdmin, month, year]);

  useEffect(() => {
    void loadStatutory();
  }, [loadStatutory]);

  const runCalc = useCallback(async () => {
    const qs = new URLSearchParams({
      action: 'tax_calculator',
      ...calcInput,
    });
    const res = await apiFetch(`/hrms/statutory?${qs.toString()}`).catch(() => null);
    if (res?.success) setCalcResult(res.data);
  }, [calcInput]);

  useEffect(() => {
    if (subTab === 'calculator') void runCalc();
  }, [subTab, runCalc]);

  const handleSaveRules = async () => {
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/statutory?action=settings', {
        method: 'POST',
        body: JSON.stringify({
          pf_enabled: settings.pf_enabled ? 1 : 0,
          pf_employee_rate: parseFloat(settings.pf_employee_rate) || 12,
          pf_employer_rate: parseFloat(settings.pf_employer_rate) || 12,
          pf_wage_ceiling: parseFloat(settings.pf_wage_ceiling) || 15000,
          pf_cap_at_ceiling: settings.pf_cap_at_ceiling ? 1 : 0,
          esi_enabled: settings.esi_enabled ? 1 : 0,
          esi_employee_rate: parseFloat(settings.esi_employee_rate) || 0.75,
          esi_employer_rate: parseFloat(settings.esi_employer_rate) || 3.25,
          esi_wage_limit: parseFloat(settings.esi_wage_limit) || 21000,
          pt_enabled: settings.pt_enabled ? 1 : 0,
          pt_state: settings.pt_state,
          pt_slabs: ptPresets[settings.pt_state] || undefined,
          tds_enabled: settings.tds_enabled ? 1 : 0,
          default_tax_regime: settings.default_tax_regime,
          financial_year: settings.financial_year.trim() || '2026-27',
        }),
      });
      if (res.success) {
        notify(_t("Saved"), _t("Statutory PF, ESIC, PT & TDS rules saved."));
        void loadStatutory();
      } else {
        notify(_t("Error"), res.error || _t("Could not save statutory rules."));
      }
    } finally {
      setSaving(false);
    }
  };

  const openDeclEdit = (row: any) => {
    setDeclForm({
      employee_id: String(row.employee_id),
      employee_name: row.employee_name || 'Employee',
      tax_regime: row.tax_regime === 'old' ? 'old' : 'new',
      pan_number: row.pan_number || '',
      uan_number: row.uan_number || '',
      esic_number: row.esic_number || '',
      pf_applicable: Boolean(Number(row.pf_applicable ?? 1)),
      esi_applicable: Boolean(Number(row.esi_applicable ?? 1)),
      pt_applicable: Boolean(Number(row.pt_applicable ?? 1)),
      sec_80c: String(row.sec_80c ?? '0'),
      sec_80d: String(row.sec_80d ?? '0'),
      hra_exemption_annual: String(row.hra_exemption_annual ?? '0'),
      other_exemptions_annual: String(row.other_exemptions_annual ?? '0'),
      tds_override_monthly: row.tds_override_monthly != null ? String(row.tds_override_monthly) : '',
    });
    setDeclModal(row);
  };

  const handleSaveDecl = async () => {
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/statutory', {
        method: 'POST',
        body: JSON.stringify({
          employee_id: declForm.employee_id,
          financial_year: settings.financial_year,
          tax_regime: declForm.tax_regime,
          pan_number: declForm.pan_number.trim().toUpperCase(),
          uan_number: declForm.uan_number.trim(),
          esic_number: declForm.esic_number.trim(),
          pf_applicable: declForm.pf_applicable ? 1 : 0,
          esi_applicable: declForm.esi_applicable ? 1 : 0,
          pt_applicable: declForm.pt_applicable ? 1 : 0,
          sec_80c: parseFloat(declForm.sec_80c) || 0,
          sec_80d: parseFloat(declForm.sec_80d) || 0,
          hra_exemption_annual: parseFloat(declForm.hra_exemption_annual) || 0,
          other_exemptions_annual: parseFloat(declForm.other_exemptions_annual) || 0,
          tds_override_monthly: declForm.tds_override_monthly.trim() !== '' ? parseFloat(declForm.tds_override_monthly) : null,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), _t("Tax declaration saved."));
        setDeclModal(null);
        void loadStatutory();
      } else {
        notify(_t("Error"), res.error || _t("Could not save tax profile."));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const rows = challanReport.rows || [];
    if (rows.length === 0) {
      notify(_t("No Data"), _t("Run payroll for this month first."));
      return;
    }
    const headers = ['Emp Code', 'Employee', 'PAN', 'UAN', 'ESIC IP', 'Gross', 'PF EE', 'PF ER', 'ESI EE', 'ESI ER', 'PT', 'TDS', 'Regime'];
    const csvRows = [
      headers.join(','),
      ...rows.map((r) =>
        [
          r.emp_code || '',
          r.employee_name || '',
          r.pan_number || '',
          r.uan_number || '',
          r.esic_number || '',
          r.gross_salary || 0,
          r.pf_employee || 0,
          r.pf_employer || 0,
          r.esi_employee || 0,
          r.esi_employer || 0,
          r.pt_tax || 0,
          r.tds_tax || 0,
          (r.tax_regime_used || 'new').toUpperCase(),
        ]
          .map((c) => `"${String(c).replace(/"/g, '""')}"`)
          .join(',')
      ),
    ].join('\n');
    void exportCsvContent(`statutory_challan_${year}_${month}.csv`, csvRows);
  };

  const totals = challanReport.totals || {};

  return (
    <View style={{ gap: 12 }}>
      {/* Subtabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {isAdmin ? (
          <Button
            title={_t("Challans")}
            variant={subTab === 'challans' ? 'primary' : 'outline'}
            style={{ height: 32, paddingHorizontal: 12 }}
            onPress={() => setSubTab('challans')}
          />
        ) : null}
        <Button
          title={isAdmin ? _t("Declarations") : _t("My Tax Profile")}
          variant={subTab === 'declarations' ? 'primary' : 'outline'}
          style={{ height: 32, paddingHorizontal: 12 }}
          onPress={() => setSubTab('declarations')}
        />
        <Button
          title={_t("Regime Estimator")}
          variant={subTab === 'calculator' ? 'primary' : 'outline'}
          style={{ height: 32, paddingHorizontal: 12 }}
          onPress={() => setSubTab('calculator')}
        />
        {isAdmin ? (
          <Button
            title={_t("PF/ESI/PT/TDS Rules")}
            variant={subTab === 'rules' ? 'primary' : 'outline'}
            style={{ height: 32, paddingHorizontal: 12 }}
            onPress={() => setSubTab('rules')}
          />
        ) : null}
      </ScrollView>

      {/* CHALLANS */}
      {subTab === 'challans' && isAdmin ? (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Card style={{ flex: 1, padding: 12 }}>
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted }}>{_t("EPF Total (EE+ER)")}</Text>
              <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, marginTop: 2 }}>
                {formatMoneyExact((totals.pf_employee_total || 0) + (totals.pf_employer_total || 0), currency)}
              </Text>
              <Text style={{ fontSize: 10, color: colors.textSubtle }}>
                EE {formatMoneyExact(totals.pf_employee_total || 0, currency)}
              </Text>
            </Card>
            <Card style={{ flex: 1, padding: 12 }}>
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted }}>{_t("ESIC Total")}</Text>
              <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, marginTop: 2 }}>
                {formatMoneyExact((totals.esi_employee_total || 0) + (totals.esi_employer_total || 0), currency)}
              </Text>
              <Text style={{ fontSize: 10, color: colors.textSubtle }}>
                EE {formatMoneyExact(totals.esi_employee_total || 0, currency)}
              </Text>
            </Card>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Card style={{ flex: 1, padding: 12 }}>
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted }}>{_t("Prof. Tax")} ({settings.pt_state})</Text>
              <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, marginTop: 2 }}>
                {formatMoneyExact(totals.pt_total || 0, currency)}
              </Text>
            </Card>
            <Card style={{ flex: 1, padding: 12 }}>
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: colors.textMuted }}>{_t("TDS (Sec 192)")}</Text>
              <Text style={{ fontSize: 15, fontWeight: '800', color: colors.danger, marginTop: 2 }}>
                {formatMoneyExact(totals.tds_total || 0, currency)}
              </Text>
            </Card>
          </View>

          <Button
            title={_t("Export Statutory Challan CSV")}
            variant="outline"
            icon={<Download size={14} color={colors.accent} />}
            onPress={handleExportCsv}
          />

          {challanReport.rows.length === 0 ? (
            <Card>
              <Text style={{ textAlign: 'center', fontSize: 12.5, color: colors.textMuted, paddingVertical: 18 }}>
                {_t("No processed payroll records for")} {month}/{year}.
              </Text>
            </Card>
          ) : (
            challanReport.rows.map((r) => (
              <Card key={String(r.id)} style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{r.employee_name}</Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {r.emp_code} • PAN: {r.pan_number || '—'}
                    </Text>
                  </View>
                  <Badge label={(r.tax_regime_used || 'new').toUpperCase()} tone="info" />
                </View>
                <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                  PF EE: {formatMoneyExact(r.pf_employee, currency)} • ESI EE: {formatMoneyExact(r.esi_employee, currency)} • PT: {formatMoneyExact(r.pt_tax, currency)} • TDS: {formatMoneyExact(r.tds_tax, currency)}
                </Text>
              </Card>
            ))
          )}
        </View>
      ) : null}

      {/* DECLARATIONS */}
      {subTab === 'declarations' ? (
        <View style={{ gap: 10 }}>
          {loading ? (
            <Card><Text style={{ textAlign: 'center', color: colors.textMuted, paddingVertical: 16 }}>{_t("Loading...")}</Text></Card>
          ) : declarations.length === 0 ? (
            <Card><Text style={{ textAlign: 'center', color: colors.textMuted, paddingVertical: 16 }}>{_t("No tax profiles found.")}</Text></Card>
          ) : (
            declarations.map((row) => {
              const p = row.preview || {};
              return (
                <Card key={String(row.employee_id)} style={{ gap: 8 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{row.employee_name}</Text>
                      <Text style={{ fontSize: 11, color: colors.textMuted }}>
                        {row.emp_code} • PAN: {row.pan_number || '—'}
                      </Text>
                    </View>
                    <Badge
                      label={`${(row.tax_regime || 'new').toUpperCase()} ${_t("Regime")}`}
                      tone={row.tax_regime === 'old' ? 'warning' : 'info'}
                    />
                  </View>
                  <Text style={{ fontSize: 11.5, color: colors.text }}>
                    {_t("Est. Monthly Statutory:")} {formatMoneyExact(p.total_employee_statutory || 0, currency)} (PF {formatMoneyExact(p.pf_employee || 0, currency)} • PT {formatMoneyExact(p.pt_tax || 0, currency)} • TDS {formatMoneyExact(p.tds_tax || 0, currency)})
                  </Text>
                  <Button
                    title={_t("Edit Tax Regime & Declarations")}
                    variant="outline"
                    style={{ height: 32 }}
                    icon={<Edit2 size={13} color={colors.accent} />}
                    onPress={() => openDeclEdit(row)}
                  />
                </Card>
              );
            })
          )}
        </View>
      ) : null}

      {/* TAX REGIME ESTIMATOR */}
      {subTab === 'calculator' ? (
        <View style={{ gap: 10 }}>
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Calculator size={16} color={colors.accent} />
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{_t("New vs Old Tax Estimator")}</Text>
            </View>
            <FieldInput
              label={`${_t("Annual Gross Salary")} (${currency})`}
              value={calcInput.annual_gross}
              onChangeText={(v) => setCalcInput((p) => ({ ...p, annual_gross: v }))}
              keyboardType="numeric"
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={_t("80C (Old)")}
                  value={calcInput.sec_80c}
                  onChangeText={(v) => setCalcInput((p) => ({ ...p, sec_80c: v }))}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={_t("80D Medical")}
                  value={calcInput.sec_80d}
                  onChangeText={(v) => setCalcInput((p) => ({ ...p, sec_80d: v }))}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={_t("HRA Exempt (Yr)")}
                  value={calcInput.hra_exemption_annual}
                  onChangeText={(v) => setCalcInput((p) => ({ ...p, hra_exemption_annual: v }))}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={_t("Emp PF (Yr)")}
                  value={calcInput.emp_pf_annual}
                  onChangeText={(v) => setCalcInput((p) => ({ ...p, emp_pf_annual: v }))}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <Button title={_t("Compare Tax Regimes")} onPress={runCalc} style={{ backgroundColor: colors.accent }} />
          </Card>

          {calcResult ? (
            (['new_regime', 'old_regime'] as const).map((k) => {
              const d = calcResult[k];
              const isBest =
                (k === 'new_regime' && calcResult.recommended === 'new') ||
                (k === 'old_regime' && calcResult.recommended === 'old');
              return (
                <Card key={k} accentColor={isBest ? colors.success : undefined} style={{ gap: 6 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>
                      {k === 'new_regime' ? _t("New Regime (FY 26-27)") : _t("Old Regime")}
                    </Text>
                    {isBest ? <Badge label={`${_t("Saves")} ${formatMoneyExact(calcResult.annual_savings, currency)}`} tone="success" /> : null}
                  </View>
                  <Text style={{ fontSize: 12, color: colors.textMuted }}>
                    {_t("Taxable:")} {formatMoneyExact(d.taxable_income, currency)} • {_t("87A Rebate:")} {formatMoneyExact(d.rebate_87a, currency)}
                  </Text>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.danger }}>
                    {_t("Monthly TDS:")} {formatMoneyExact(d.monthly_tds, currency)}/mo ({_t("Yr:")} {formatMoneyExact(d.annual_tax, currency)})
                  </Text>
                </Card>
              );
            })
          ) : null}
        </View>
      ) : null}

      {/* TENANT RULES */}
      {subTab === 'rules' && isAdmin ? (
        <View style={{ gap: 10 }}>
          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{_t("Provident Fund (EPF)")}</Text>
              <Switch value={settings.pf_enabled} onValueChange={(v) => setSettings((p) => ({ ...p, pf_enabled: v }))} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("EE %")} value={settings.pf_employee_rate} onChangeText={(v) => setSettings((p) => ({ ...p, pf_employee_rate: v }))} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("ER %")} value={settings.pf_employer_rate} onChangeText={(v) => setSettings((p) => ({ ...p, pf_employer_rate: v }))} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1.2 }}>
                <FieldInput label={_t("Ceiling")} value={settings.pf_wage_ceiling} onChangeText={(v) => setSettings((p) => ({ ...p, pf_wage_ceiling: v }))} keyboardType="numeric" />
              </View>
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 12, color: colors.textMuted, flex: 1 }}>{_t("Cap PF wages at ₹15,000 ceiling")}</Text>
              <Switch value={settings.pf_cap_at_ceiling} onValueChange={(v) => setSettings((p) => ({ ...p, pf_cap_at_ceiling: v }))} />
            </View>
          </Card>

          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{_t("ESIC Compliance")}</Text>
              <Switch value={settings.esi_enabled} onValueChange={(v) => setSettings((p) => ({ ...p, esi_enabled: v }))} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("EE %")} value={settings.esi_employee_rate} onChangeText={(v) => setSettings((p) => ({ ...p, esi_employee_rate: v }))} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("ER %")} value={settings.esi_employer_rate} onChangeText={(v) => setSettings((p) => ({ ...p, esi_employer_rate: v }))} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1.2 }}>
                <FieldInput label={_t("Gross Limit")} value={settings.esi_wage_limit} onChangeText={(v) => setSettings((p) => ({ ...p, esi_wage_limit: v }))} keyboardType="numeric" />
              </View>
            </View>
          </Card>

          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{_t("Professional Tax (PT)")}</Text>
              <Switch value={settings.pt_enabled} onValueChange={(v) => setSettings((p) => ({ ...p, pt_enabled: v }))} />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {PT_STATES.map((st) => (
                <Button
                  key={st}
                  title={st}
                  variant={settings.pt_state === st ? 'primary' : 'outline'}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={() => setSettings((p) => ({ ...p, pt_state: st }))}
                />
              ))}
            </ScrollView>
          </Card>

          <Card style={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>{_t("Income Tax (TDS)")}</Text>
              <Switch value={settings.tds_enabled} onValueChange={(v) => setSettings((p) => ({ ...p, tds_enabled: v }))} />
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                title={_t("New Regime")}
                variant={settings.default_tax_regime === 'new' ? 'primary' : 'outline'}
                style={{ flex: 1, height: 34 }}
                onPress={() => setSettings((p) => ({ ...p, default_tax_regime: 'new' }))}
              />
              <Button
                title={_t("Old Regime")}
                variant={settings.default_tax_regime === 'old' ? 'primary' : 'outline'}
                style={{ flex: 1, height: 34 }}
                onPress={() => setSettings((p) => ({ ...p, default_tax_regime: 'old' }))}
              />
            </View>
          </Card>

          <Button title={_t("Save Statutory Rules")} loading={saving} onPress={handleSaveRules} style={{ backgroundColor: colors.accent }} />
        </View>
      ) : null}

      {/* Edit Tax Declaration Modal */}
      <KeyboardModal visible={Boolean(declModal)} onRequestClose={() => setDeclModal(null)}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={17} color={colors.accent} />
              <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }}>{declForm.employee_name}</Text>
            </View>
            <TouchableOpacity onPress={() => setDeclModal(null)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                title={_t("New Regime")}
                variant={declForm.tax_regime === 'new' ? 'primary' : 'outline'}
                style={{ flex: 1, height: 34 }}
                onPress={() => setDeclForm((p) => ({ ...p, tax_regime: 'new' }))}
              />
              <Button
                title={_t("Old Regime")}
                variant={declForm.tax_regime === 'old' ? 'primary' : 'outline'}
                style={{ flex: 1, height: 34 }}
                onPress={() => setDeclForm((p) => ({ ...p, tax_regime: 'old' }))}
              />
            </View>

            <FieldInput
              label={_t("PAN Number")}
              value={declForm.pan_number}
              onChangeText={(v) => setDeclForm((p) => ({ ...p, pan_number: v.toUpperCase() }))}
              placeholder="ABCDE1234F"
            />

            {isAdmin ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput label={_t("PF UAN")} value={declForm.uan_number} onChangeText={(v) => setDeclForm((p) => ({ ...p, uan_number: v }))} />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput label={_t("ESIC IP #")} value={declForm.esic_number} onChangeText={(v) => setDeclForm((p) => ({ ...p, esic_number: v }))} />
                </View>
              </View>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("80C (Old)")} value={declForm.sec_80c} onChangeText={(v) => setDeclForm((p) => ({ ...p, sec_80c: v }))} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("80D (Old)")} value={declForm.sec_80d} onChangeText={(v) => setDeclForm((p) => ({ ...p, sec_80d: v }))} keyboardType="numeric" />
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("HRA Exempt (Yr)")} value={declForm.hra_exemption_annual} onChangeText={(v) => setDeclForm((p) => ({ ...p, hra_exemption_annual: v }))} keyboardType="numeric" />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("NPS/Home Loan")} value={declForm.other_exemptions_annual} onChangeText={(v) => setDeclForm((p) => ({ ...p, other_exemptions_annual: v }))} keyboardType="numeric" />
              </View>
            </View>

            {isAdmin ? (
              <>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <Button
                    title={declForm.pf_applicable ? '✓ PF ON' : 'PF OFF'}
                    variant={declForm.pf_applicable ? 'primary' : 'outline'}
                    style={{ flex: 1, height: 30 }}
                    onPress={() => setDeclForm((p) => ({ ...p, pf_applicable: !p.pf_applicable }))}
                  />
                  <Button
                    title={declForm.esi_applicable ? '✓ ESI ON' : 'ESI OFF'}
                    variant={declForm.esi_applicable ? 'primary' : 'outline'}
                    style={{ flex: 1, height: 30 }}
                    onPress={() => setDeclForm((p) => ({ ...p, esi_applicable: !p.esi_applicable }))}
                  />
                  <Button
                    title={declForm.pt_applicable ? '✓ PT ON' : 'PT OFF'}
                    variant={declForm.pt_applicable ? 'primary' : 'outline'}
                    style={{ flex: 1, height: 30 }}
                    onPress={() => setDeclForm((p) => ({ ...p, pt_applicable: !p.pt_applicable }))}
                  />
                </View>
                <FieldInput
                  label={_t("Manual TDS Override (/mo, optional)")}
                  value={declForm.tds_override_monthly}
                  onChangeText={(v) => setDeclForm((p) => ({ ...p, tds_override_monthly: v }))}
                  keyboardType="numeric"
                  placeholder="Auto"
                />
              </>
            ) : null}

            <Button title={_t("Save Tax Profile")} loading={saving} onPress={handleSaveDecl} style={{ backgroundColor: colors.accent }} />
          </ScrollView>
        </Card>
      </KeyboardModal>
    </View>
  );
};
