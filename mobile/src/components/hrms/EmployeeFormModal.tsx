import React, { useState, useEffect, useMemo } from 'react';
import { View, Text, ScrollView, TouchableOpacity, Switch } from 'react-native';
import { X, Save } from 'lucide-react-native';
import { apiFetch } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { Card, Button, FieldInput, KeyboardModal } from '../ui/Primitives';
import {
  BLOOD_GROUPS,
  EMPLOYEE_STATUSES,
  EMPLOYMENT_TYPES,
  GENDER_OPTIONS,
  getLocalDateString,
} from '../../constants/hrms';
import { notify } from '../../utils/feedback';
import { useI18n } from '../../i18n/I18nContext';

interface Props {
  visible: boolean;
  employee: any | null;
  departments: any[];
  designations: any[];
  offices?: any[];
  managers: any[];
  onClose: () => void;
  onSaved: () => void;
}

const isEmailOk = (email: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
const isPhoneOk = (phone: string) => {
  const digits = phone.replace(/\D/g, '').length;
  return digits >= 7 && digits <= 15 && /^\+?[0-9\s\-()]+$/.test(phone.trim());
};

const ROLE_OPTIONS = ['Employee', 'Sales Associate', 'Manager', 'Admin'];
const APP_OPTIONS = [
  { id: 'hrms', label: 'HRMS' },
  { id: 'crm', label: 'CRM' },
  { id: 'inventory', label: 'Inventory' },
  { id: 'accounting', label: 'Accounting' },
  { id: 'servicedesk', label: 'ServiceDesk' },
];

export const EmployeeFormModal: React.FC<Props> = ({
  visible,
  employee,
  departments,
  designations,
  offices = [],
  managers,
  onClose,
  onSaved,
}) => {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const isEdit = Boolean(employee?.id);

  const [section, setSection] = useState<'basic' | 'job' | 'bank' | 'login'>('basic');
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    gender: 'Male',
    dob: '',
    blood_group: 'O+',
    address: '',
    department_id: '',
    office_id: '',
    designation_id: '',
    reporting_manager_id: '',
    date_of_joining: getLocalDateString(),
    employment_type: 'Full-time',
    status: 'Active',
    bank_name: '',
    account_number: '',
    ifsc_code: '',
    pan_number: '',
    create_login: true,
    user_role: 'Employee',
    user_password: '',
    assigned_apps: ['hrms'] as string[],
    user_is_active: true,
    has_linked_login: false,
  });

  useEffect(() => {
    if (!visible) return;
    setSection('basic');
    if (employee) {
      const bank = employee.bank_details || {};
      const hasLogin = Boolean(employee.user_id);
      setForm({
        first_name: employee.first_name || '',
        last_name: employee.last_name || '',
        email: employee.email || '',
        phone: employee.phone || '',
        gender: employee.gender || 'Male',
        dob: employee.dob || '',
        blood_group: employee.blood_group || 'O+',
        address: employee.address || '',
        department_id: employee.department_id ? String(employee.department_id) : '',
        office_id: employee.office_id ? String(employee.office_id) : '',
        designation_id: employee.designation_id ? String(employee.designation_id) : '',
        reporting_manager_id: employee.reporting_manager_id ? String(employee.reporting_manager_id) : '',
        date_of_joining: employee.date_of_joining || getLocalDateString(),
        employment_type: employee.employment_type || 'Full-time',
        status: employee.status || 'Active',
        bank_name: bank.bank_name || employee.bank_name || '',
        account_number: bank.account_number || employee.account_number || '',
        ifsc_code: bank.ifsc_code || employee.ifsc_code || '',
        pan_number: bank.pan_number || employee.pan_number || '',
        create_login: hasLogin,
        user_role: employee.user_role || 'Employee',
        user_password: '',
        assigned_apps: Array.isArray(employee.user_apps) && employee.user_apps.length > 0 ? employee.user_apps : ['hrms'],
        user_is_active: Number(employee.user_is_active ?? 1) !== 0,
        has_linked_login: hasLogin,
      });
    } else {
      setForm({
        first_name: '',
        last_name: '',
        email: '',
        phone: '',
        gender: 'Male',
        dob: '',
        blood_group: 'O+',
        address: '',
        department_id: departments[0]?.id ? String(departments[0].id) : '',
        office_id: offices.find((o) => Number(o.is_default) === 1)?.id ? String(offices.find((o) => Number(o.is_default) === 1).id) : '',
        designation_id: '',
        reporting_manager_id: '',
        date_of_joining: getLocalDateString(),
        employment_type: 'Full-time',
        status: 'Active',
        bank_name: '',
        account_number: '',
        ifsc_code: '',
        pan_number: '',
        create_login: true,
        user_role: 'Employee',
        user_password: '',
        assigned_apps: ['hrms'],
        user_is_active: true,
        has_linked_login: false,
      });
    }
  }, [visible, employee, departments]);

  const filteredDesignations = useMemo(() => {
    if (!form.department_id) return designations;
    return designations.filter((d) => !d.department_id || String(d.department_id) === form.department_id);
  }, [designations, form.department_id]);

  const toggleApp = (appId: string) => {
    setForm((p) => {
      const exists = p.assigned_apps.includes(appId);
      const next = exists ? p.assigned_apps.filter((a) => a !== appId) : [...p.assigned_apps, appId];
      return { ...p, assigned_apps: next };
    });
  };

  const handleSave = async () => {
    if (!form.first_name.trim() || !form.last_name.trim()) {
      setSection('basic');
      notify(_t("Validation"), _t("First Name and Last Name are required."));
      return;
    }
    if (form.create_login && !isEmailOk(form.email)) {
      setSection('basic');
      notify(_t("Validation"), _t("A valid work email is required to create a login account."));
      return;
    }
    if (!form.create_login && form.email.trim() !== '' && !isEmailOk(form.email)) {
      setSection('basic');
      notify(_t("Validation"), _t("Please enter a valid work email address."));
      return;
    }
    const cleanEmail = form.email.trim();
    if (cleanEmail !== '') {
      const dupEmp = managers.find(
        (m) =>
          (!isEdit || Number(m.id) !== Number(employee?.id)) &&
          String(m.email || '').trim().toLowerCase() === cleanEmail.toLowerCase()
      );
      if (dupEmp) {
        setSection('basic');
        notify(
          _t("Duplicate Email"),
          `${cleanEmail} is already used by ${dupEmp.first_name} ${dupEmp.last_name} (${dupEmp.emp_code}).`
        );
        return;
      }
    }
    if (form.phone.trim() !== '' && !isPhoneOk(form.phone)) {
      setSection('basic');
      notify(_t("Validation"), _t("Please enter a valid phone number (7–15 digits)."));
      return;
    }
    if (form.user_password.trim() !== '' && form.user_password.trim().length < 6) {
      setSection('login');
      notify(_t("Validation"), _t("Login password must be at least 6 characters."));
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...(isEdit ? { id: employee.id } : {}),
        first_name: form.first_name.trim(),
        last_name: form.last_name.trim(),
        email: form.email.trim(),
        phone: form.phone.trim(),
        gender: form.gender,
        dob: form.dob.trim() || null,
        blood_group: form.blood_group,
        address: form.address.trim(),
        department_id: form.department_id ? Number(form.department_id) : null,
        office_id: form.office_id ? Number(form.office_id) : null,
        designation_id: form.designation_id ? Number(form.designation_id) : null,
        reporting_manager_id: form.reporting_manager_id ? Number(form.reporting_manager_id) : null,
        date_of_joining: form.date_of_joining.trim() || null,
        employment_type: form.employment_type,
        status: form.status,
        bank_name: form.bank_name.trim(),
        account_number: form.account_number.trim(),
        ifsc_code: form.ifsc_code.trim().toUpperCase(),
        pan_number: form.pan_number.trim().toUpperCase(),
        create_login: form.create_login,
        user_role: form.user_role,
        user_password: form.user_password.trim(),
        assigned_apps: form.assigned_apps.length > 0 ? form.assigned_apps : ['hrms'],
        user_is_active: form.user_is_active,
      };

      const res = await apiFetch('/hrms/employees', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify(payload),
      });

      if (res.success) {
        const ua = res.user_account;
        let msg = res.message || (isEdit ? 'Employee profile updated.' : 'Employee created.');
        if (ua?.created) {
          msg = `${res.emp_code || 'Employee'} created with ${ua.role} login.${ua.generated_password ? ` Temp password: ${ua.generated_password}` : ''}`;
        } else if (!isEdit && ua?.linked) {
          msg = `${res.emp_code || 'Employee'} created & linked to User (${ua.role}).`;
        } else if (!isEdit && !form.create_login) {
          msg = `${res.emp_code || 'Employee'} created (HR record only, no login).`;
        }
        notify(_t("Saved"), msg);
        onSaved();
      } else {
        notify(_t("Error"), res.error || 'Could not save employee.');
      }
    } catch {
      notify(_t("Error"), _t("Network error saving employee."));
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '92%', paddingBottom: 24 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
              {isEdit ? `Edit ${employee.first_name} ${employee.last_name}` : _t("Register New Employee")}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: 'row', gap: 6, marginBottom: 12 }}>
            {(
              [
                { id: 'basic', label: '1. Basic' },
                { id: 'job', label: '2. Job' },
                { id: 'bank', label: '3. Bank' },
                { id: 'login', label: '4. Login' },
              ] as const
            ).map((tab) => (
              <Button
                key={tab.id}
                title={tab.label}
                variant={section === tab.id ? 'primary' : 'outline'}
                style={{ flex: 1, height: 32, paddingHorizontal: 2 }}
                onPress={() => setSection(tab.id)}
              />
            ))}
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
            {section === 'basic' ? (
              <>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("First Name *")}
                      value={form.first_name}
                      onChangeText={(v) => setForm((p) => ({ ...p, first_name: v }))}
                      placeholder={_t("Rahul")}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("Last Name *")}
                      value={form.last_name}
                      onChangeText={(v) => setForm((p) => ({ ...p, last_name: v }))}
                      placeholder={_t("Sharma")}
                    />
                  </View>
                </View>

                <FieldInput
                  label={_t("Work Email *")}
                  value={form.email}
                  onChangeText={(v) => setForm((p) => ({ ...p, email: v }))}
                  autoCapitalize="none"
                  keyboardType="email-address"
                  placeholder={_t("rahul@company.com")}
                />

                <FieldInput
                  label={_t("Phone Number *")}
                  value={form.phone}
                  onChangeText={(v) => setForm((p) => ({ ...p, phone: v }))}
                  keyboardType="phone-pad"
                  placeholder="+91 9876543210"
                />

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                    {_t("Gender")}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    {GENDER_OPTIONS.map((g) => (
                      <Button
                        key={g}
                        title={g}
                        variant={form.gender === g ? 'primary' : 'outline'}
                        style={{ flex: 1, height: 34 }}
                        onPress={() => setForm((p) => ({ ...p, gender: g }))}
                      />
                    ))}
                  </View>
                </View>

                <FieldInput
                  label={_t("Date of Birth (YYYY-MM-DD)")}
                  value={form.dob}
                  onChangeText={(v) => setForm((p) => ({ ...p, dob: v }))}
                  placeholder="1995-08-21"
                />

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                    {_t("Blood Group")}
                  </Text>
                  <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {BLOOD_GROUPS.map((bg) => (
                      <Button
                        key={bg}
                        title={bg}
                        variant={form.blood_group === bg ? 'primary' : 'outline'}
                        style={{ height: 32, paddingHorizontal: 12 }}
                        onPress={() => setForm((p) => ({ ...p, blood_group: bg }))}
                      />
                    ))}
                  </ScrollView>
                </View>

                <FieldInput
                  label={_t("Residential Address")}
                  value={form.address}
                  onChangeText={(v) => setForm((p) => ({ ...p, address: v }))}
                  multiline
                  placeholder={_t("Street, city, state, pin...")}
                />
              </>
            ) : null}

            {section === 'job' ? (
              <>
                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                    {_t("Department")}
                  </Text>
                  <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    <Button
                      title={_t("Unassigned")}
                      variant={form.department_id === '' ? 'primary' : 'outline'}
                      style={{ height: 32, paddingHorizontal: 10 }}
                      onPress={() => setForm((p) => ({ ...p, department_id: '', designation_id: '' }))}
                    />
                    {departments.map((d) => (
                      <Button
                        key={d.id}
                        title={d.name}
                        variant={form.department_id === String(d.id) ? 'primary' : 'outline'}
                        style={{ height: 32, paddingHorizontal: 10 }}
                        onPress={() => setForm((p) => ({ ...p, department_id: String(d.id), designation_id: '' }))}
                      />
                    ))}
                  </ScrollView>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                    {_t("Assigned Office")}
                  </Text>
                  <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    <Button
                      title={_t("Default / Unassigned")}
                      variant={form.office_id === '' ? 'primary' : 'outline'}
                      style={{ height: 32, paddingHorizontal: 10 }}
                      onPress={() => setForm((p) => ({ ...p, office_id: '' }))}
                    />
                    {offices.map((o) => (
                      <Button
                        key={o.id}
                        title={o.name}
                        variant={form.office_id === String(o.id) ? 'primary' : 'outline'}
                        style={{ height: 32, paddingHorizontal: 10 }}
                        onPress={() => setForm((p) => ({ ...p, office_id: String(o.id) }))}
                      />
                    ))}
                  </ScrollView>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                    {_t("Designation")}
                  </Text>
                  <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    <Button
                      title={_t("None")}
                      variant={form.designation_id === '' ? 'primary' : 'outline'}
                      style={{ height: 32, paddingHorizontal: 10 }}
                      onPress={() => setForm((p) => ({ ...p, designation_id: '' }))}
                    />
                    {filteredDesignations.map((des) => (
                      <Button
                        key={des.id}
                        title={des.name}
                        variant={form.designation_id === String(des.id) ? 'primary' : 'outline'}
                        style={{ height: 32, paddingHorizontal: 10 }}
                        onPress={() => setForm((p) => ({ ...p, designation_id: String(des.id) }))}
                      />
                    ))}
                  </ScrollView>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                    {_t("Reporting Manager")}
                  </Text>
                  <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    <Button
                      title={_t("None")}
                      variant={form.reporting_manager_id === '' ? 'primary' : 'outline'}
                      style={{ height: 32, paddingHorizontal: 10 }}
                      onPress={() => setForm((p) => ({ ...p, reporting_manager_id: '' }))}
                    />
                    {managers
                      .filter((m) => !employee?.id || String(m.id) !== String(employee.id))
                      .map((m) => (
                        <Button
                          key={m.id}
                          title={`${m.first_name} ${m.last_name}`}
                          variant={form.reporting_manager_id === String(m.id) ? 'primary' : 'outline'}
                          style={{ height: 32, paddingHorizontal: 10 }}
                          onPress={() => setForm((p) => ({ ...p, reporting_manager_id: String(m.id) }))}
                        />
                      ))}
                  </ScrollView>
                </View>

                <FieldInput
                  label={_t("Date of Joining (YYYY-MM-DD)")}
                  value={form.date_of_joining}
                  onChangeText={(v) => setForm((p) => ({ ...p, date_of_joining: v }))}
                  placeholder="2026-04-01"
                />

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                    {_t("Employment Type")}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {EMPLOYMENT_TYPES.map((et) => (
                      <Button
                        key={et}
                        title={et}
                        variant={form.employment_type === et ? 'primary' : 'outline'}
                        style={{ height: 32, paddingHorizontal: 10 }}
                        onPress={() => setForm((p) => ({ ...p, employment_type: et }))}
                      />
                    ))}
                  </View>
                </View>

                <View style={{ gap: 6 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                    {_t("Employment Status")}
                  </Text>
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {EMPLOYEE_STATUSES.map((st) => (
                      <Button
                        key={st}
                        title={st}
                        variant={form.status === st ? 'primary' : 'outline'}
                        style={{ height: 32, paddingHorizontal: 10 }}
                        onPress={() => setForm((p) => ({ ...p, status: st }))}
                      />
                    ))}
                  </View>
                </View>
              </>
            ) : null}

            {section === 'bank' ? (
              <>
                <FieldInput
                  label={_t("Bank Name")}
                  value={form.bank_name}
                  onChangeText={(v) => setForm((p) => ({ ...p, bank_name: v }))}
                  placeholder={_t("HDFC Bank")}
                />
                <FieldInput
                  label={_t("Account Number")}
                  value={form.account_number}
                  onChangeText={(v) => setForm((p) => ({ ...p, account_number: v }))}
                  keyboardType="numeric"
                  placeholder="5010023948102"
                />
                <FieldInput
                  label={_t("IFSC Code")}
                  value={form.ifsc_code}
                  onChangeText={(v) => setForm((p) => ({ ...p, ifsc_code: v.toUpperCase() }))}
                  autoCapitalize="characters"
                  placeholder={_t("HDFC0000123")}
                />
                <FieldInput
                  label={_t("PAN Number")}
                  value={form.pan_number}
                  onChangeText={(v) => setForm((p) => ({ ...p, pan_number: v.toUpperCase() }))}
                  autoCapitalize="characters"
                  placeholder={_t("ABCDE1234F")}
                />
              </>
            ) : null}

            {section === 'login' ? (
              <>
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: 12,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.cardMuted,
                  }}
                >
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                      {form.has_linked_login ? _t("Linked System User") : _t("Grant System Login Access")}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                      {form.has_linked_login
                        ? _t("Changes update their system login role, modules, and status.")
                        : _t("Enable to create an account in Users with explicit role & password.")}
                    </Text>
                  </View>
                  <Switch
                    value={Boolean(form.create_login)}
                    disabled={form.has_linked_login}
                    onValueChange={(v) => setForm((p) => ({ ...p, create_login: v }))}
                  />
                </View>

                {form.create_login ? (
                  <>
                    <View style={{ gap: 6 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                        {_t("Login Role")}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                        {ROLE_OPTIONS.map((r) => (
                          <Button
                            key={r}
                            title={r}
                            variant={form.user_role === r ? 'primary' : 'outline'}
                            style={{ height: 32, paddingHorizontal: 10 }}
                            onPress={() => setForm((p) => ({ ...p, user_role: r }))}
                          />
                        ))}
                      </View>
                    </View>

                    <View style={{ gap: 6 }}>
                      <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>
                        {_t("Application Access")}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                        {APP_OPTIONS.map((app) => (
                          <Button
                            key={app.id}
                            title={app.label}
                            variant={form.assigned_apps.includes(app.id) ? 'primary' : 'outline'}
                            style={{ height: 32, paddingHorizontal: 10 }}
                            onPress={() => toggleApp(app.id)}
                          />
                        ))}
                      </View>
                    </View>

                    <FieldInput
                      label={form.has_linked_login ? _t("Reset Password (Optional)") : _t("Initial Password (Optional)")}
                      value={form.user_password}
                      onChangeText={(v) => setForm((p) => ({ ...p, user_password: v }))}
                      secureTextEntry
                      autoCapitalize="none"
                      placeholder={form.has_linked_login ? _t("Blank = keep current password") : _t("Blank = auto-generate & email")}
                    />

                    {form.has_linked_login ? (
                      <View
                        style={{
                          flexDirection: 'row',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          padding: 12,
                          borderRadius: 12,
                          borderWidth: 1,
                          borderColor: colors.border,
                          backgroundColor: colors.cardMuted,
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                            {_t("Account Active (Allow Sign In)")}
                          </Text>
                          <Text style={{ fontSize: 11, color: colors.textMuted }}>
                            {_t("Turn off to immediately revoke app/web login.")}
                          </Text>
                        </View>
                        <Switch
                          value={Boolean(form.user_is_active)}
                          onValueChange={(v) => setForm((p) => ({ ...p, user_is_active: v }))}
                        />
                      </View>
                    ) : null}
                  </>
                ) : null}
              </>
            ) : null}

            <View style={{ flexDirection: 'row', gap: 10, marginTop: 6 }}>
              <Button title={_t("Cancel")} variant="outline" onPress={onClose} style={{ flex: 1 }} />
              <Button
                title={isEdit ? _t("Save Profile") : _t("Create Employee")}
                icon={<Save size={15} color={colors.primaryText} />}
                onPress={handleSave}
                loading={saving}
                style={{ flex: 1 }}
              />
            </View>
          </ScrollView>
        </Card>
    </KeyboardModal>
  );
};
