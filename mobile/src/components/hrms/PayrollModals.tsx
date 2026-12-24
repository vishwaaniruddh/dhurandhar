import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
} from 'react-native';
import { X, Calculator, Plus, Trash2, Check, FileText, Share2, History } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { apiFetch } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { Card, Badge, Button, FieldInput, KeyboardModal } from '../ui/Primitives';
import { DatePickerField } from '../ui/DateTimePickerField';
import {
  MONTH_NAMES,
  formatMoneyExact,
  getStatusTone,
  numberToWordsINR,
} from '../../constants/hrms';
import { notify, shareTextOrCopy } from '../../utils/feedback';
import { useI18n } from '../../i18n/I18nContext';

const CALC_TYPES = [
  { id: 'fixed', label: 'Fixed Amount' },
  { id: 'percentage_of_basic', label: '% of Basic' },
  { id: 'percentage_of_ctc', label: '% of CTC' },
  { id: 'percentage_of_gross', label: '% of Gross' },
  { id: 'formula', label: 'Formula' },
];

export const SalaryPackageModal: React.FC<{
  visible: boolean;
  structure: any | null;
  employees: any[];
  templates: any[];
  components: any[];
  onClose: () => void;
  onSaved: () => void;
}> = ({ visible, structure, employees, templates, components, onClose, onSaved }) => {
  const { t: _t } = useI18n();
  const { user } = useAuth();
  const { colors } = useTheme();
  const currency = user?.currency_symbol || '₹';

  const [employeeId, setEmployeeId] = useState('');
  const [templateId, setTemplateId] = useState('');
  const [ctcAnnual, setCtcAnnual] = useState('600000');
  const [ctcMonthly, setCtcMonthly] = useState('50000');
  const [rows, setRows] = useState<{ code: string; name: string; type: 'Earning' | 'Deduction'; amount: string; component_id?: number }[]>([]);
  const [customName, setCustomName] = useState('');
  const [customType, setCustomType] = useState<'Earning' | 'Deduction'>('Earning');
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().split('T')[0]);
  const [revisionType, setRevisionType] = useState<'Appraisal' | 'Promotion' | 'Initial Setup' | 'Correction'>('Appraisal');
  const [revisionReason, setRevisionReason] = useState('');
  const [simulating, setSimulating] = useState(false);
  const [saving, setSaving] = useState(false);

  const runSimulate = async (annualVal: number, monthlyVal: number, tplVal: string) => {
    setSimulating(true);
    try {
      const res = await apiFetch('/hrms/salary-components?action=simulate', {
        method: 'POST',
        body: JSON.stringify({
          ctc_annual: annualVal,
          ctc_monthly: monthlyVal,
          template_id: tplVal ? Number(tplVal) : null,
        }),
      });
      if (res.success && res.data) {
        const list = Array.isArray(res.data.breakdown_all) ? res.data.breakdown_all : [];
        setRows(
          list.map((it: any) => ({
            component_id: it.component_id,
            code: it.code,
            name: it.name,
            type: it.type === 'Deduction' ? 'Deduction' : 'Earning',
            amount: String(it.amount || 0),
          }))
        );
      }
    } finally {
      setSimulating(false);
    }
  };

  useEffect(() => {
    if (!visible) return;
    if (structure) {
      setEmployeeId(String(structure.employee_id || ''));
      setTemplateId(structure.template_id ? String(structure.template_id) : '');
      setEffectiveDate(new Date().toISOString().split('T')[0]);
      setRevisionType('Appraisal');
      setRevisionReason('');
      const ann = Number(structure.ctc_annual || (structure.net_salary || 0) * 12);
      const mo = Number(structure.ctc_monthly || (ann > 0 ? Math.round(ann / 12) : 0));
      setCtcAnnual(String(ann));
      setCtcMonthly(String(mo));

      let br: any[] = Array.isArray(structure.breakdown) ? structure.breakdown : [];
      if (br.length === 0 && structure.breakdown_json) {
        try {
          br = JSON.parse(structure.breakdown_json);
        } catch {
          br = [];
        }
      }
      if (Array.isArray(br) && br.length > 0) {
        setRows(
          br.map((it: any) => ({
            component_id: it.component_id,
            code: it.code || it.name,
            name: it.name || it.component_name,
            type: it.type === 'Deduction' ? 'Deduction' : 'Earning',
            amount: String(it.amount || 0),
          }))
        );
      } else {
        const fallback: typeof rows = [];
        if (Number(structure.basic || 0) > 0) fallback.push({ code: 'BASIC', name: 'Basic Pay', type: 'Earning', amount: String(structure.basic) });
        if (Number(structure.hra || 0) > 0) fallback.push({ code: 'HRA', name: 'HRA', type: 'Earning', amount: String(structure.hra) });
        if (Number(structure.da || 0) > 0) fallback.push({ code: 'DA', name: 'DA', type: 'Earning', amount: String(structure.da) });
        if (Number(structure.special_allowance || 0) > 0) fallback.push({ code: 'SPECIAL', name: 'Special Allowance', type: 'Earning', amount: String(structure.special_allowance) });
        if (Number(structure.pf_deduction || 0) > 0) fallback.push({ code: 'PF', name: 'Provident Fund', type: 'Deduction', amount: String(structure.pf_deduction) });
        if (Number(structure.esi_deduction || 0) > 0) fallback.push({ code: 'ESI', name: 'ESI', type: 'Deduction', amount: String(structure.esi_deduction) });
        if (Number(structure.tax_deduction || 0) > 0) fallback.push({ code: 'TDS', name: 'Professional Tax / TDS', type: 'Deduction', amount: String(structure.tax_deduction) });
        setRows(fallback);
      }
    } else {
      setEmployeeId(employees[0]?.id ? String(employees[0].id) : '');
      const firstTpl = templates[0]?.id ? String(templates[0].id) : '';
      setTemplateId(firstTpl);
      setEffectiveDate(new Date().toISOString().split('T')[0]);
      setRevisionType('Initial Setup');
      setRevisionReason('');
      setCtcAnnual('600000');
      setCtcMonthly('50000');
      setRows([]);
      if (firstTpl || components.length > 0) {
        runSimulate(600000, 50000, firstTpl);
      }
    }
  }, [visible, structure, employees, templates, components.length]);

  const totalEarnings = rows.filter((r) => r.type === 'Earning').reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
  const totalDeductions = rows.filter((r) => r.type === 'Deduction').reduce((s, r) => s + (parseFloat(r.amount) || 0), 0);
  const netPay = Math.max(0, totalEarnings - totalDeductions);

  const findVal = (codePrefix: string) => {
    const match = rows.find((r) => String(r.code || r.name).toUpperCase().includes(codePrefix));
    return match ? parseFloat(match.amount) || 0 : 0;
  };

  const handleSave = async () => {
    if (!employeeId) {
      notify(_t("Validation"), _t("Please select an employee."));
      return;
    }
    setSaving(true);
    try {
      const breakdownPayload = rows.map((r) => ({
        component_id: r.component_id || null,
        code: r.code,
        name: r.name,
        type: r.type,
        amount: parseFloat(r.amount) || 0,
      }));
      const res = await apiFetch('/hrms/payroll?action=structure', {
        method: 'POST',
        body: JSON.stringify({
          employee_id: Number(employeeId),
          template_id: templateId ? Number(templateId) : null,
          ctc_annual: parseFloat(ctcAnnual) || netPay * 12,
          ctc_monthly: parseFloat(ctcMonthly) || netPay,
          breakdown: breakdownPayload,
          basic: findVal('BASIC') || Math.round(totalEarnings * 0.5),
          hra: findVal('HRA'),
          da: findVal('DA'),
          special_allowance: findVal('SPECIAL'),
          pf_deduction: findVal('PF'),
          esi_deduction: findVal('ESI'),
          tax_deduction: findVal('TAX') || findVal('TDS') || findVal('PT'),
          other_deductions: 0,
          net_salary: netPay,
          effective_date: effectiveDate.trim(),
          revision_type: revisionType,
          revision_reason: revisionReason.trim(),
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || 'Employee compensation package saved.');
        onSaved();
      } else {
        notify(_t("Error"), res.error || 'Could not save salary structure.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '92%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
              {structure ? `Edit ${structure.employee_name}'s Package` : _t("Configure Salary Package")}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
            {!structure ? (
              <>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("EMPLOYEE *")}</Text>
                <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {employees.map((e) => (
                    <Button
                      key={e.id}
                      title={`${e.first_name} ${e.last_name}`}
                      variant={employeeId === String(e.id) ? 'primary' : 'outline'}
                      style={{ height: 30, paddingHorizontal: 10 }}
                      onPress={() => setEmployeeId(String(e.id))}
                    />
                  ))}
                </ScrollView>
              </>
            ) : null}

            <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("STRUCTURE TEMPLATE")}</Text>
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              <Button
                title={_t("Dedicated Custom")}
                variant={templateId === '' ? 'primary' : 'outline'}
                style={{ height: 30, paddingHorizontal: 10 }}
                onPress={() => setTemplateId('')}
              />
              {templates.map((tpl) => (
                <Button
                  key={tpl.id}
                  title={tpl.name}
                  variant={templateId === String(tpl.id) ? 'primary' : 'outline'}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={() => setTemplateId(String(tpl.id))}
                />
              ))}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={_t("Annual CTC")}
                  value={ctcAnnual}
                  onChangeText={(v) => {
                    setCtcAnnual(v);
                    const n = parseFloat(v) || 0;
                    setCtcMonthly(String(Math.round(n / 12)));
                  }}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={_t("Monthly Target")}
                  value={ctcMonthly}
                  onChangeText={(v) => {
                    setCtcMonthly(v);
                    const n = parseFloat(v) || 0;
                    setCtcAnnual(String(Math.round(n * 12)));
                  }}
                  keyboardType="numeric"
                />
              </View>
            </View>

            <Button
              title={_t("Recalculate from Formula Engine")}
              variant="outline"
              loading={simulating}
              icon={<Calculator size={14} color={colors.accent} />}
              onPress={() => runSimulate(parseFloat(ctcAnnual) || 0, parseFloat(ctcMonthly) || 0, templateId)}
            />

            {rows.map((r, idx) => (
              <View key={idx} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <View style={{ flex: 1.3 }}>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{r.name}</Text>
                  <Text style={{ fontSize: 10, color: r.type === 'Deduction' ? colors.danger : colors.success }}>
                    {r.type} • {r.code}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    value={r.amount}
                    onChangeText={(v) =>
                      setRows((prev) => prev.map((it, i) => (i === idx ? { ...it, amount: v } : it)))
                    }
                    keyboardType="numeric"
                  />
                </View>
                <TouchableOpacity
                  onPress={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                  style={{ padding: 6 }}
                >
                  <Trash2 size={15} color={colors.danger} />
                </TouchableOpacity>
              </View>
            ))}

            {/* Quick Add Custom Head */}
            <Card style={{ backgroundColor: colors.cardMuted, gap: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("+ ADD CUSTOM HEAD")}</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput value={customName} onChangeText={setCustomName} placeholder={_t("Bonus / LTA / PT")} />
                </View>
                <Button
                  title={customType}
                  variant="outline"
                  style={{ height: 44, paddingHorizontal: 10 }}
                  onPress={() => setCustomType((t) => (t === 'Earning' ? 'Deduction' : 'Earning'))}
                />
                <Button
                  title={_t("Add")}
                  style={{ height: 44, paddingHorizontal: 12 }}
                  icon={<Plus size={14} color={colors.primaryText} />}
                  onPress={() => {
                    if (!customName.trim()) return;
                    setRows((p) => [
                      ...p,
                      {
                        code: customName.trim().toUpperCase().replace(/[^A-Z0-9]/g, '_'),
                        name: customName.trim(),
                        type: customType,
                        amount: '0',
                      },
                    ]);
                    setCustomName('');
                  }}
                />
              </View>
            </Card>

            <Card style={{ backgroundColor: colors.successBg, gap: 4 }}>
              <Text style={{ fontSize: 12, color: colors.text }}>
                {_t("Gross:")} {formatMoneyExact(totalEarnings, currency)} {_t("• Deductions:")} {formatMoneyExact(totalDeductions, currency)}
              </Text>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.success }}>
                {_t("Monthly Net Take-Home:")} {formatMoneyExact(netPay, currency)}
              </Text>
            </Card>

            <Card style={{ backgroundColor: colors.cardMuted, gap: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("REVISION AUDIT TRAIL")}</Text>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {(['Appraisal', 'Promotion', 'Initial Setup', 'Correction'] as const).map((rt) => (
                  <Button
                    key={rt}
                    title={rt}
                    variant={revisionType === rt ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setRevisionType(rt)}
                  />
                ))}
              </View>
              <DatePickerField
                label={_t("Effective Date")}
                value={effectiveDate}
                onChange={setEffectiveDate}
              />
              <FieldInput
                label={_t("Revision Note / Reason")}
                value={revisionReason}
                onChangeText={setRevisionReason}
                placeholder={_t("e.g., Annual increment")}
              />
            </Card>

            <Button title={_t("Save Salary Package")} loading={saving} onPress={handleSave} />
          </ScrollView>
        </Card>
    </KeyboardModal>
  );
};

export const TemplateFormModal: React.FC<{
  visible: boolean;
  template: any | null;
  components: any[];
  onClose: () => void;
  onSaved: () => void;
}> = ({ visible, template, components, onClose, onSaved }) => {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const isEdit = Boolean(template?.id);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [description, setDescription] = useState('');
  const [annualCtcDefault, setAnnualCtcDefault] = useState('600000');
  const [selectedCompIds, setSelectedCompIds] = useState<number[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (template) {
      setName(template.name || '');
      setCode(template.code || '');
      setDescription(template.description || '');
      setAnnualCtcDefault(String(template.annual_ctc_default || '600000'));
      const ids = Array.isArray(template.items) ? template.items.map((it: any) => Number(it.component_id)) : [];
      setSelectedCompIds(ids);
    } else {
      setName('');
      setCode('');
      setDescription('');
      setAnnualCtcDefault('600000');
      setSelectedCompIds(components.map((c) => Number(c.id)));
    }
  }, [visible, template, components]);

  const handleSave = async () => {
    if (!name.trim()) {
      notify(_t("Validation"), _t("Template name is required."));
      return;
    }
    setSaving(true);
    try {
      const items = components
        .filter((c) => selectedCompIds.includes(Number(c.id)))
        .map((c) => ({
          component_id: c.id,
          calculation_type: c.calculation_type || 'fixed',
          value: parseFloat(c.default_value) || 0,
          formula: c.formula || null,
        }));

      const res = await apiFetch('/hrms/salary-components?action=template', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(isEdit ? { id: template.id } : {}),
          name: name.trim(),
          code: code.trim().toUpperCase(),
          description: description.trim(),
          annual_ctc_default: parseFloat(annualCtcDefault) || 0,
          items,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || 'Salary template saved.');
        onSaved();
      } else {
        notify(_t("Error"), res.error || 'Could not save template.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
              {isEdit ? _t("Edit Template") : _t("New Salary Structure Template")}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
            <FieldInput label={_t("Template Name *")} value={name} onChangeText={setName} placeholder={_t("Standard Engineering Grade")} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput label={_t("Code")} value={code} onChangeText={(v) => setCode(v.toUpperCase())} placeholder="STD_ENG" />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={_t("Default Annual CTC")}
                  value={annualCtcDefault}
                  onChangeText={setAnnualCtcDefault}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <FieldInput label={_t("Description")} value={description} onChangeText={setDescription} multiline />

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>
                {_t("SALARY HEADS (")}{selectedCompIds.length})
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity onPress={() => setSelectedCompIds(components.map((c) => Number(c.id)))}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.accent }}>{_t("Select All")}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setSelectedCompIds([])}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.danger }}>{_t("Clear")}</Text>
                </TouchableOpacity>
              </View>
            </View>

            {components.map((c) => {
              const cid = Number(c.id);
              const checked = selectedCompIds.includes(cid);
              return (
                <TouchableOpacity
                  key={cid}
                  onPress={() =>
                    setSelectedCompIds((p) => (checked ? p.filter((x) => x !== cid) : [...p, cid]))
                  }
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    padding: 10,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: checked ? colors.primary : colors.border,
                    backgroundColor: colors.card,
                  }}
                >
                  <View
                    style={{
                      width: 18,
                      height: 18,
                      borderRadius: 5,
                      borderWidth: 2,
                      borderColor: checked ? colors.primary : colors.border,
                      backgroundColor: checked ? colors.primary : 'transparent',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {checked ? <Check size={11} color={colors.primaryText} /> : null}
                  </View>
                  <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: colors.text }}>
                    {c.name} ({c.code})
                  </Text>
                  <Badge label={c.type} tone={c.type === 'Deduction' ? 'danger' : 'success'} />
                </TouchableOpacity>
              );
            })}

            <Button title={_t("Save Template")} loading={saving} onPress={handleSave} />
          </ScrollView>
        </Card>
    </KeyboardModal>
  );
};

export const ComponentFormModal: React.FC<{
  visible: boolean;
  component: any | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ visible, component, onClose, onSaved }) => {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const isEdit = Boolean(component?.id);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [type, setType] = useState<'Earning' | 'Deduction'>('Earning');
  const [calcType, setCalcType] = useState('fixed');
  const [defaultVal, setDefaultVal] = useState('0');
  const [formula, setFormula] = useState('');
  const [isStatutory, setIsStatutory] = useState(false);
  const [isTaxable, setIsTaxable] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    if (component) {
      setName(component.name || '');
      setCode(component.code || '');
      setType(component.type === 'Deduction' ? 'Deduction' : 'Earning');
      setCalcType(component.calculation_type || 'fixed');
      setDefaultVal(String(component.default_value ?? 0));
      setFormula(component.formula || '');
      setIsStatutory(Boolean(Number(component.is_statutory)));
      setIsTaxable(Boolean(Number(component.is_taxable ?? 1)));
    } else {
      setName('');
      setCode('');
      setType('Earning');
      setCalcType('fixed');
      setDefaultVal('0');
      setFormula('');
      setIsStatutory(false);
      setIsTaxable(true);
    }
  }, [visible, component]);

  const handleSave = async () => {
    if (!name.trim() || !code.trim()) {
      notify(_t("Validation"), _t("Component Name and Code are required."));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/salary-components', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(isEdit ? { id: component.id } : {}),
          name: name.trim(),
          code: code.trim().toUpperCase(),
          type,
          calculation_type: calcType,
          default_value: parseFloat(defaultVal) || 0,
          formula: formula.trim() || null,
          is_statutory: isStatutory ? 1 : 0,
          is_taxable: isTaxable ? 1 : 0,
          affects_gross: 1,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || 'Salary component saved.');
        onSaved();
      } else {
        notify(_t("Error"), res.error || 'Could not save component.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
              {isEdit ? _t("Edit Salary Head") : _t("New Salary Component")}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
            <FieldInput label={_t("Component Name *")} value={name} onChangeText={setName} placeholder={_t("Conveyance Allowance")} />
            <FieldInput
              label={_t("Unique Code *")}
              value={code}
              editable={!isEdit}
              onChangeText={(v) => setCode(v.toUpperCase())}
              placeholder={_t("CONV")}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {(['Earning', 'Deduction'] as const).map((t) => (
                <Button
                  key={t}
                  title={t}
                  variant={type === t ? 'primary' : 'outline'}
                  style={{ flex: 1, height: 34 }}
                  onPress={() => setType(t)}
                />
              ))}
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {CALC_TYPES.map((ct) => (
                <Button
                  key={ct.id}
                  title={ct.label}
                  variant={calcType === ct.id ? 'primary' : 'outline'}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={() => setCalcType(ct.id)}
                />
              ))}
            </ScrollView>

            {calcType === 'formula' ? (
              <View style={{ gap: 6 }}>
                <FieldInput
                  label={_t("Formula Expression")}
                  value={formula}
                  onChangeText={setFormula}
                  placeholder={_t("min([BASIC] * 0.12, 1800)")}
                />
                <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                  {['[BASIC]', '[CTC_MONTHLY]', '[GROSS]', 'min(', 'max('].map((tok) => (
                    <Button
                      key={tok}
                      title={tok}
                      variant="outline"
                      style={{ height: 26, paddingHorizontal: 8 }}
                      onPress={() => setFormula((f) => `${f}${tok}`)}
                    />
                  ))}
                </View>
              </View>
            ) : (
              <FieldInput
                label={calcType === 'fixed' ? 'Default Amount' : 'Percentage Value (%)'}
                value={defaultVal}
                onChangeText={setDefaultVal}
                keyboardType="decimal-pad"
              />
            )}

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{_t("Statutory Head (PF/ESI/PT)")}</Text>
              <Switch value={isStatutory} onValueChange={setIsStatutory} />
            </View>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{_t("Taxable Component")}</Text>
              <Switch value={isTaxable} onValueChange={setIsTaxable} />
            </View>

            <Button title={_t("Save Component")} loading={saving} onPress={handleSave} />
          </ScrollView>
        </Card>
    </KeyboardModal>
  );
};

export const PayslipDetailModal: React.FC<{
  visible: boolean;
  run: any | null;
  onClose: () => void;
}> = ({ visible, run, onClose }) => {
  const { t: _t } = useI18n();
  const router = useRouter();
  const { user } = useAuth();
  const { colors } = useTheme();
  const currency = user?.currency_symbol || '₹';

  const [detail, setDetail] = useState<any>(run);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !run?.id) return;
    setDetail(run);
    setLoading(true);
    apiFetch(`/hrms/payroll?id=${run.id}`)
      .then((res) => {
        if (res.success && res.data) setDetail(res.data);
      })
      .finally(() => setLoading(false));
  }, [visible, run]);

  if (!run) return null;
  const slip = detail || run;
  const items: any[] = Array.isArray(slip.items) ? slip.items : [];
  const earnings = items.filter((i) => i.type === 'Earning');
  const deductions = items.filter((i) => i.type === 'Deduction');

  const fallbackEarnings = [
    { name: 'Basic Pay', amount: slip.basic },
    { name: 'HRA', amount: slip.hra },
    { name: 'DA', amount: slip.da },
    { name: 'Special Allowance', amount: slip.special_allowance },
  ].filter((x) => Number(x.amount || 0) > 0);

  const fallbackDeductions = [
    { name: 'Provident Fund (PF)', amount: slip.pf_deduction },
    { name: 'ESI Deduction', amount: slip.esi_deduction },
    { name: 'Tax / TDS / PT', amount: slip.tax_deduction },
    { name: 'Other Deductions', amount: slip.other_deductions },
  ].filter((x) => Number(x.amount || 0) > 0);

  const dispEarnings = earnings.length > 0 ? earnings : fallbackEarnings;
  const dispDeductions = deductions.length > 0 ? deductions : fallbackDeductions;

  const handleShareSlip = () => {
    const lines = [
      `${user?.tenant_name || 'Organization'} — Salary Payslip`,
      `Period: ${MONTH_NAMES[(slip.month || 1) - 1]} ${slip.year}`,
      `Employee: ${slip.employee_name} (${slip.emp_code || ''})`,
      `Gross Salary: ${formatMoneyExact(slip.gross_salary, currency)}`,
      Number(slip.overtime_pay || 0) > 0 ? `Overtime Pay: ${formatMoneyExact(slip.overtime_pay, currency)}` : '',
      `Deductions: ${formatMoneyExact(slip.total_deductions, currency)}`,
      `NET TAKE-HOME: ${formatMoneyExact(slip.net_salary, currency)}`,
      `(${numberToWordsINR(Number(slip.net_salary || 0))})`,
    ].filter(Boolean);
    shareTextOrCopy(`Payslip ${slip.emp_code} ${slip.month}/${slip.year}`, lines.join('\n'));
  };

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{slip.employee_name}</Text>
              <Text style={{ fontSize: 11, color: colors.textMuted }}>
                {slip.emp_code} • {MONTH_NAMES[(slip.month || 1) - 1]} {slip.year}
              </Text>
            </View>
            <Badge label={slip.status || 'Processed'} tone={getStatusTone(slip.status)} />
            <TouchableOpacity onPress={onClose} style={{ marginLeft: 8 }}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
            <Card style={{ backgroundColor: colors.cardMuted, gap: 3 }}>
              <Text style={{ fontSize: 11, color: colors.textMuted }}>
                {_t("Dept:")} {slip.department_name || '—'} {_t("• Role:")} {slip.designation_name || '—'}
              </Text>
              <Text style={{ fontSize: 11, color: colors.textMuted }}>
                {_t("Bank:")} {slip.bank_name || '—'} • A/C: {slip.account_number || '—'} {_t("• PAN:")} {slip.pan_number || '—'}
              </Text>
              {slip.paid_on ? (
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.success }}>{_t("Paid on:")} {slip.paid_on}</Text>
              ) : null}
              {Number(slip.total_days || 0) > 0 ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                  <Badge label={`${Number(slip.paid_days || 0)}/${Number(slip.total_days || 0)} ${_t("Paid Days")}`} tone="info" />
                  <Badge label={`P:${Number(slip.present_days || 0)} · PL:${Number(slip.paid_leave_days || 0)} · Hol:${Number(slip.holiday_days || 0)}`} tone="neutral" />
                  {Number(slip.lop_days || 0) > 0 ? (
                    <Badge label={`${_t("LOP:")} ${Number(slip.lop_days)}d (-${formatMoneyExact(slip.lop_deduction, currency)})`} tone="danger" />
                  ) : null}
                </View>
              ) : null}
            </Card>

            {loading ? (
              <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center' }}>{_t("Loading itemized lines...")}</Text>
            ) : null}

            <Card style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.success }}>{_t("EARNINGS")}</Text>
              {dispEarnings.map((it: any, idx: number) => (
                <View key={idx} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 12, color: colors.text }}>{it.component_name || it.name}</Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.success }}>
                    +{formatMoneyExact(it.amount, currency)}
                  </Text>
                </View>
              ))}
              {Number(slip.overtime_pay || 0) > 0 ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <Text style={{ fontSize: 12, color: colors.text }}>
                    {_t("Overtime Pay (")}{slip.overtime_hours || 0}h)
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.success }}>
                    +{formatMoneyExact(slip.overtime_pay, currency)}
                  </Text>
                </View>
              ) : null}
            </Card>

            <Card style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.danger }}>{_t("DEDUCTIONS")}</Text>
              {dispDeductions.length === 0 ? (
                <Text style={{ fontSize: 12, color: colors.textSubtle }}>{_t("No deductions recorded.")}</Text>
              ) : (
                dispDeductions.map((it: any, idx: number) => (
                  <View key={idx} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                    <Text style={{ fontSize: 12, color: colors.text }}>{it.component_name || it.name}</Text>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.danger }}>
                      -{formatMoneyExact(it.amount, currency)}
                    </Text>
                  </View>
                ))
              )}
            </Card>

            <Card style={{ backgroundColor: colors.successBg, gap: 4 }}>
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.success }}>
                {_t("NET TAKE-HOME:")} {formatMoneyExact(slip.net_salary, currency)}
              </Text>
              <Text style={{ fontSize: 11, color: colors.textMuted }}>
                {numberToWordsINR(Number(slip.net_salary || 0))}
              </Text>
            </Card>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                title={_t("Share Slip")}
                variant="outline"
                style={{ flex: 1 }}
                icon={<Share2 size={14} color={colors.text} />}
                onPress={handleShareSlip}
              />
              <Button
                title={_t("Full A4 Slip")}
                style={{ flex: 1 }}
                icon={<FileText size={14} color={colors.primaryText} />}
                onPress={() => {
                  onClose();
                  router.push(`/(app)/hrms/payslip?id=${slip.id}` as any);
                }}
              />
            </View>
          </ScrollView>
        </Card>
    </KeyboardModal>
  );
};

export const SalaryRevisionHistoryModal: React.FC<{
  visible: boolean;
  employeeId?: number | null;
  employeeName: string;
  onClose: () => void;
}> = ({ visible, employeeId, employeeName, onClose }) => {
  const { t: _t } = useI18n();
  const { user } = useAuth();
  const { colors } = useTheme();
  const currency = user?.currency_symbol || '₹';
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<any[]>([]);

  useEffect(() => {
    if (!visible) return;
    setLoading(true);
    const url = employeeId ? `/hrms/payroll?action=revisions&employee_id=${employeeId}` : `/hrms/payroll?action=revisions&ess=1`;
    apiFetch(url)
      .then((res) => {
        if (res.success && Array.isArray(res.data)) setRows(res.data);
        else setRows([]);
      })
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  }, [visible, employeeId]);

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
      <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '88%', paddingBottom: 24, gap: 10 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
            <History size={17} color={colors.accent} />
            <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }} numberOfLines={1}>
              {employeeName} • {_t("Revisions")}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose}>
            <X size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        <ScrollView contentContainerStyle={{ gap: 8 }}>
          {loading ? (
            <Text style={{ textAlign: 'center', color: colors.textMuted, paddingVertical: 18, fontSize: 12 }}>
              {_t("Loading revision history...")}
            </Text>
          ) : rows.length === 0 ? (
            <Card style={{ backgroundColor: colors.cardMuted }}>
              <Text style={{ textAlign: 'center', color: colors.textMuted, paddingVertical: 14, fontSize: 12 }}>
                {_t("No salary revisions logged yet.")}
              </Text>
            </Card>
          ) : (
            rows.map((rev) => {
              const diff = Number(rev.increment_amount || 0);
              const pct = Number(rev.increment_percent || 0);
              return (
                <Card key={String(rev.id)} style={{ backgroundColor: colors.cardMuted, gap: 4 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <Badge label={rev.revision_type} tone="info" />
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>{rev.effective_date}</Text>
                  </View>
                  <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text }}>
                    {formatMoneyExact(rev.new_ctc_annual, currency)}/yr ({formatMoneyExact(rev.new_monthly_net, currency)}/mo)
                  </Text>
                  {Number(rev.previous_ctc_annual || 0) > 0 ? (
                    <Text style={{ fontSize: 11.5, fontWeight: '700', color: diff >= 0 ? colors.success : colors.danger }}>
                      {diff >= 0 ? '+' : ''}{pct.toFixed(1)}% ({diff >= 0 ? '+' : ''}{formatMoneyExact(diff, currency)} vs {formatMoneyExact(rev.previous_ctc_annual, currency)})
                    </Text>
                  ) : null}
                  {rev.reason ? (
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>{rev.reason}</Text>
                  ) : null}
                </Card>
              );
            })
          )}
        </ScrollView>
        <Button title={_t("Close")} variant="outline" onPress={onClose} />
      </Card>
    </KeyboardModal>
  );
};
