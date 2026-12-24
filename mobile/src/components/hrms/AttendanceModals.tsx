import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { X, Upload, Download, CheckCircle2, Copy, MapPin } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { apiFetch, getDefaultApiBaseUrl } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { Card, Badge, Button, FieldInput, KeyboardModal } from '../ui/Primitives';
import { TimePickerField } from '../ui/DateTimePickerField';
import { getLocalDateString, parseCsvText } from '../../constants/hrms';
import { exportCsvContent, notify, shareTextOrCopy } from '../../utils/feedback';
import { useI18n } from '../../i18n/I18nContext';

const BRANDS = ['ZKTeco', 'eSSL', 'Hikvision', 'Matrix', 'BioEnable', 'Other'];
const CONN_TYPES = ['ADMS_Cloud_Push', 'LAN_Direct', 'API_Webhook'];
const VERIFY_TYPES = ['Fingerprint', 'Face', 'RFID_Card', 'PIN'];
const PUNCH_STATES = ['Auto', 'Check-In', 'Check-Out'];

export const AttendanceSettingsModal: React.FC<{
  visible: boolean;
  onClose: () => void;
  onSaved: () => void;
}> = ({ visible, onClose, onSaved }) => {
  const { t: _t } = useI18n();
  const { user } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();
  const apiBase = getDefaultApiBaseUrl();

  const [tab, setTab] = useState<'shift' | 'biometric' | 'webhook' | 'geofence'>('shift');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [form, setForm] = useState({
    shift_start: '09:30:00',
    shift_end: '18:30:00',
    grace_minutes: '15',
    half_day_hours: '4.50',
    full_day_hours: '8.00',
    overtime_threshold: '9.00',
    biometric_device_brand: 'ZKTeco',
    biometric_device_ip: '192.168.1.201',
    biometric_device_port: '4370',
    biometric_device_key: '',
    auto_sync_enabled: false,
    webhook_secret: '',
    geofence_enabled: false,
    geofence_radius_meters: '100',
    allow_wfh: true,
    wfh_requires_approval: false,
  });

  useEffect(() => {
    if (!visible) return;
    apiFetch('/hrms/attendance/settings')
      .then((res) => {
        if (res.success && res.data) {
          const d = res.data;
          setForm({
            shift_start: d.shift_start || '09:30:00',
            shift_end: d.shift_end || '18:30:00',
            grace_minutes: String(d.grace_minutes ?? '15'),
            half_day_hours: String(d.half_day_hours ?? '4.50'),
            full_day_hours: String(d.full_day_hours ?? '8.00'),
            overtime_threshold: String(d.overtime_threshold ?? '9.00'),
            biometric_device_brand: d.biometric_device_brand || 'ZKTeco',
            biometric_device_ip: d.biometric_device_ip || '192.168.1.201',
            biometric_device_port: String(d.biometric_device_port ?? '4370'),
            biometric_device_key: d.biometric_device_key || '',
            auto_sync_enabled: Boolean(Number(d.auto_sync_enabled)),
            webhook_secret: d.webhook_secret || '',
            geofence_enabled: Boolean(Number(d.geofence_enabled)),
            geofence_radius_meters: String(d.geofence_radius_meters ?? '100'),
            allow_wfh: d.allow_wfh === undefined ? true : Boolean(Number(d.allow_wfh)),
            wfh_requires_approval: Boolean(Number(d.wfh_requires_approval ?? 0)),
          });
        }
      })
      .catch(() => {});
  }, [visible]);

  const handleTest = async () => {
    setTesting(true);
    try {
      const res = await apiFetch('/hrms/attendance/settings?action=test_biometric', {
        method: 'POST',
        body: JSON.stringify({
          biometric_device_brand: form.biometric_device_brand,
          biometric_device_ip: form.biometric_device_ip,
          biometric_device_port: Number(form.biometric_device_port || 4370),
        }),
      });
      notify(res.success ? 'Handshake OK' : 'Connection Failed', res.message || res.error || 'Tested.');
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/attendance/settings', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          grace_minutes: Number(form.grace_minutes) || 15,
          half_day_hours: parseFloat(form.half_day_hours) || 4.5,
          full_day_hours: parseFloat(form.full_day_hours) || 8.0,
          overtime_threshold: parseFloat(form.overtime_threshold) || 9.0,
          biometric_device_port: Number(form.biometric_device_port) || 4370,
          auto_sync_enabled: form.auto_sync_enabled ? 1 : 0,
          geofence_enabled: form.geofence_enabled ? 1 : 0,
          geofence_radius_meters: Math.max(10, Math.min(50000, Number(form.geofence_radius_meters) || 100)),
          allow_wfh: form.allow_wfh ? 1 : 0,
          wfh_requires_approval: form.wfh_requires_approval ? 1 : 0,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), _t("Attendance & shift rules updated."));
        onSaved();
      } else {
        notify(_t("Error"), res.error || 'Could not save settings.');
      }
    } finally {
      setSaving(false);
    }
  };

  const webhookUrl = `${apiBase}/hrms/attendance/webhook?tenant_id=${user?.tenant_id || 1}&secret=${form.webhook_secret}`;

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Attendance & Shift Rules")}</Text>
            <TouchableOpacity onPress={onClose}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: 'row', gap: 6 }}>
            {(
              [
                { id: 'shift', label: 'Shift' },
                { id: 'geofence', label: 'Geofence' },
                { id: 'biometric', label: 'Biometric' },
                { id: 'webhook', label: 'Webhook' },
              ] as const
            ).map((t) => (
              <Button
                key={t.id}
                title={t.label}
                variant={tab === t.id ? 'primary' : 'outline'}
                style={{ flex: 1, height: 32, paddingHorizontal: 4 }}
                onPress={() => setTab(t.id)}
              />
            ))}
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
            {tab === 'shift' ? (
              <>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <TimePickerField
                      label={_t("Shift Start")}
                      value={form.shift_start}
                      includeSeconds
                      onChange={(v) => setForm((p) => ({ ...p, shift_start: v }))}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <TimePickerField
                      label={_t("Shift End")}
                      value={form.shift_end}
                      includeSeconds
                      onChange={(v) => setForm((p) => ({ ...p, shift_end: v }))}
                    />
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("Grace Minutes")}
                      value={form.grace_minutes}
                      onChangeText={(v) => setForm((p) => ({ ...p, grace_minutes: v }))}
                      keyboardType="numeric"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("OT Threshold (hrs)")}
                      value={form.overtime_threshold}
                      onChangeText={(v) => setForm((p) => ({ ...p, overtime_threshold: v }))}
                      keyboardType="decimal-pad"
                    />
                  </View>
                </View>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("Half-Day Hrs")}
                      value={form.half_day_hours}
                      onChangeText={(v) => setForm((p) => ({ ...p, half_day_hours: v }))}
                      keyboardType="decimal-pad"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("Full-Day Hrs")}
                      value={form.full_day_hours}
                      onChangeText={(v) => setForm((p) => ({ ...p, full_day_hours: v }))}
                      keyboardType="decimal-pad"
                    />
                  </View>
                </View>
              </>
            ) : null}

            {tab === 'biometric' ? (
              <>
                <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("DEVICE BRAND")}</Text>
                <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {BRANDS.map((b) => (
                    <Button
                      key={b}
                      title={b}
                      variant={form.biometric_device_brand === b ? 'primary' : 'outline'}
                      style={{ height: 30, paddingHorizontal: 10 }}
                      onPress={() => setForm((p) => ({ ...p, biometric_device_brand: b }))}
                    />
                  ))}
                </ScrollView>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 2 }}>
                    <FieldInput
                      label={_t("Device IP / Host")}
                      value={form.biometric_device_ip}
                      onChangeText={(v) => setForm((p) => ({ ...p, biometric_device_ip: v }))}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("Port")}
                      value={form.biometric_device_port}
                      onChangeText={(v) => setForm((p) => ({ ...p, biometric_device_port: v }))}
                      keyboardType="numeric"
                    />
                  </View>
                </View>
                <FieldInput
                  label={_t("Comm Key")}
                  value={form.biometric_device_key}
                  onChangeText={(v) => setForm((p) => ({ ...p, biometric_device_key: v }))}
                />
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, fontWeight: '600', color: colors.text }}>{_t("Auto-Sync Enabled")}</Text>
                  <Switch
                    value={form.auto_sync_enabled}
                    onValueChange={(v) => setForm((p) => ({ ...p, auto_sync_enabled: v }))}
                  />
                </View>
                <Button title={_t("Test Machine Connection")} variant="outline" loading={testing} onPress={handleTest} />
              </>
            ) : null}

            {tab === 'webhook' ? (
              <Card style={{ backgroundColor: colors.cardMuted, gap: 8 }}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{_t("ADMS Cloud Webhook URL")}</Text>
                <Text style={{ fontSize: 11, color: colors.textMuted }}>{webhookUrl}</Text>
                <Button
                  title={_t("Copy Webhook URL")}
                  variant="outline"
                  icon={<Copy size={13} color={colors.text} />}
                  onPress={() => shareTextOrCopy('ADMS Webhook URL', webhookUrl)}
                />
                <FieldInput
                  label={_t("Webhook Secret")}
                  value={form.webhook_secret}
                  onChangeText={(v) => setForm((p) => ({ ...p, webhook_secret: v }))}
                />
              </Card>
            ) : null}

            {tab === 'geofence' ? (
              <View style={{ gap: 12 }}>
                <Card style={{ backgroundColor: colors.cardMuted, gap: 10 }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                        {_t("Enforce Office Geofencing")}
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                        {_t("Require employees punching in/out from Office to be within the configured meter radius.")}
                      </Text>
                    </View>
                    <Switch
                      value={form.geofence_enabled}
                      onValueChange={(v) => setForm((p) => ({ ...p, geofence_enabled: v }))}
                    />
                  </View>

                  <FieldInput
                    label={_t("Allowed Punch Radius (meters)")}
                    value={form.geofence_radius_meters}
                    onChangeText={(v) => setForm((p) => ({ ...p, geofence_radius_meters: v }))}
                    keyboardType="numeric"
                    placeholder="100"
                  />
                  <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                    {['50', '100', '200', '500'].map((preset) => (
                      <Button
                        key={preset}
                        title={`${preset}m`}
                        variant={form.geofence_radius_meters === preset ? 'primary' : 'outline'}
                        style={{ height: 30, paddingHorizontal: 10 }}
                        onPress={() => setForm((p) => ({ ...p, geofence_radius_meters: preset }))}
                      />
                    ))}
                  </View>
                </Card>

                <Card style={{ backgroundColor: colors.cardMuted }}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                        {_t("Allow Work From Home (WFH)")}
                      </Text>
                      <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                        {_t("Ask employees on punch-in whether they are working from Office or Home.")}
                      </Text>
                    </View>
                    <Switch
                      value={form.allow_wfh}
                      onValueChange={(v) => setForm((p) => ({ ...p, allow_wfh: v }))}
                    />
                  </View>
                </Card>

                {form.allow_wfh ? (
                  <Card style={{ backgroundColor: colors.cardMuted }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
                          {_t("Require WFH Pre-Approval")}
                        </Text>
                        <Text style={{ fontSize: 11, color: colors.textMuted, marginTop: 2 }}>
                          {_t("Block WFH clock-in unless the employee has an approved WFH request covering today.")}
                        </Text>
                      </View>
                      <Switch
                        value={form.wfh_requires_approval}
                        onValueChange={(v) => setForm((p) => ({ ...p, wfh_requires_approval: v }))}
                      />
                    </View>
                  </Card>
                ) : null}

                <Button
                  title={_t("Manage Office Locations")}
                  variant="outline"
                  icon={<MapPin size={14} color={colors.accent} />}
                  onPress={() => {
                    onClose();
                    router.push('/(app)/hrms/offices' as any);
                  }}
                />
              </View>
            ) : null}

            <Button title={_t("Save Settings")} loading={saving} onPress={handleSave} />
          </ScrollView>
        </Card>
    </KeyboardModal>
  );
};

export const BiometricDeviceModal: React.FC<{
  visible: boolean;
  device: any | null;
  onClose: () => void;
  onSaved: () => void;
}> = ({ visible, device, onClose, onSaved }) => {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const isEdit = Boolean(device?.id);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    device_name: '',
    serial_number: '',
    brand: 'ZKTeco',
    model_name: 'ZKTeco K40',
    device_ip: '',
    device_port: '4370',
    comm_key: '0',
    connection_type: 'ADMS_Cloud_Push',
    location: 'HQ Facility',
    status: 'Online',
    notes: '',
  });

  useEffect(() => {
    if (!visible) return;
    if (device) {
      setForm({
        device_name: device.device_name || '',
        serial_number: device.serial_number || '',
        brand: device.brand || 'ZKTeco',
        model_name: device.model_name || 'ZKTeco K40',
        device_ip: device.device_ip || '',
        device_port: String(device.device_port ?? '4370'),
        comm_key: String(device.comm_key ?? '0'),
        connection_type: device.connection_type || 'ADMS_Cloud_Push',
        location: device.location || 'HQ Facility',
        status: device.status || 'Online',
        notes: device.notes || '',
      });
    } else {
      setForm({
        device_name: '',
        serial_number: '',
        brand: 'ZKTeco',
        model_name: 'ZKTeco K40',
        device_ip: '',
        device_port: '4370',
        comm_key: '0',
        connection_type: 'ADMS_Cloud_Push',
        location: 'HQ Facility',
        status: 'Online',
        notes: '',
      });
    }
  }, [visible, device]);

  const handleSave = async () => {
    if (!form.device_name.trim() || !form.serial_number.trim()) {
      notify(_t("Validation"), _t("Device Name and Serial Number are required."));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/biometric-devices', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(isEdit ? { id: device.id } : {}),
          ...form,
          device_name: form.device_name.trim(),
          serial_number: form.serial_number.trim().toUpperCase(),
          device_port: Number(form.device_port) || 4370,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || 'Biometric terminal saved.');
        onSaved();
      } else {
        notify(_t("Error"), res.error || 'Could not save device.');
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
              {isEdit ? _t("Edit Terminal") : _t("Register Biometric Terminal")}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 16 }}>
            <FieldInput
              label={_t("Terminal Name *")}
              value={form.device_name}
              onChangeText={(v) => setForm((p) => ({ ...p, device_name: v }))}
              placeholder={_t("HQ Lobby Scanner")}
            />
            <FieldInput
              label={_t("Serial Number *")}
              value={form.serial_number}
              onChangeText={(v) => setForm((p) => ({ ...p, serial_number: v.toUpperCase() }))}
              placeholder={_t("ZK881920012")}
            />
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {BRANDS.map((b) => (
                <Button
                  key={b}
                  title={b}
                  variant={form.brand === b ? 'primary' : 'outline'}
                  style={{ height: 28, paddingHorizontal: 10 }}
                  onPress={() => setForm((p) => ({ ...p, brand: b }))}
                />
              ))}
            </ScrollView>
            <FieldInput
              label={_t("Model Name")}
              value={form.model_name}
              onChangeText={(v) => setForm((p) => ({ ...p, model_name: v }))}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 2 }}>
                <FieldInput
                  label={_t("IP Address")}
                  value={form.device_ip}
                  onChangeText={(v) => setForm((p) => ({ ...p, device_ip: v }))}
                  placeholder="192.168.1.201"
                />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={_t("Port")}
                  value={form.device_port}
                  onChangeText={(v) => setForm((p) => ({ ...p, device_port: v }))}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {CONN_TYPES.map((ct) => (
                <Button
                  key={ct}
                  title={ct.replace(/_/g, ' ')}
                  variant={form.connection_type === ct ? 'primary' : 'outline'}
                  style={{ height: 28, paddingHorizontal: 8 }}
                  onPress={() => setForm((p) => ({ ...p, connection_type: ct }))}
                />
              ))}
            </View>
            <FieldInput label={_t("Location")} value={form.location} onChangeText={(v) => setForm((p) => ({ ...p, location: v }))} />
            <Button title={isEdit ? _t("Update Terminal") : _t("Register Terminal")} loading={saving} onPress={handleSave} />
          </ScrollView>
        </Card>
    </KeyboardModal>
  );
};

export const SimulatePunchModal: React.FC<{
  visible: boolean;
  devices: any[];
  employees: any[];
  onClose: () => void;
  onSimulated: () => void;
}> = ({ visible, devices, employees, onClose, onSimulated }) => {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const [saving, setSaving] = useState(false);
  const [deviceId, setDeviceId] = useState('');
  const [biometricId, setBiometricId] = useState('');
  const [verifyType, setVerifyType] = useState('Fingerprint');
  const [punchState, setPunchState] = useState('Auto');

  useEffect(() => {
    if (!visible) return;
    setDeviceId(devices[0]?.id ? String(devices[0].id) : '');
    setBiometricId(employees[0]?.biometric_id || employees[0]?.emp_code || '');
  }, [visible, devices, employees]);

  const handleSimulate = async () => {
    if (!biometricId.trim()) {
      notify(_t("Validation"), _t("Enter Employee Code or Biometric ID."));
      return;
    }
    setSaving(true);
    try {
      const now = new Date();
      const punchTime = `${getLocalDateString(now)} ${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes()
      ).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;
      const res = await apiFetch('/hrms/biometric-devices?action=simulate_punch', {
        method: 'POST',
        body: JSON.stringify({
          device_id: deviceId ? Number(deviceId) : 0,
          biometric_id: biometricId.trim(),
          verify_type: verifyType,
          punch_state: punchState,
          punch_time: punchTime,
        }),
      });
      if (res.success) {
        notify(_t("Simulated"), res.message || 'Punch event processed.');
        onSimulated();
      } else {
        notify(_t("Error"), res.error || 'Simulation failed.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose} align="center">
        <Card style={{ maxHeight: '85%', gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Simulate Live Terminal Punch")}</Text>
            <TouchableOpacity onPress={onClose}>
              <X size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10 }}>
            {devices.length > 0 ? (
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {devices.map((d) => (
                  <Button
                    key={d.id}
                    title={d.device_name}
                    variant={deviceId === String(d.id) ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setDeviceId(String(d.id))}
                  />
                ))}
              </ScrollView>
            ) : null}
            <FieldInput
              label={_t("Biometric ID or Employee Code *")}
              value={biometricId}
              onChangeText={setBiometricId}
              placeholder={_t("EMP001")}
            />
            {employees.length > 0 ? (
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {employees.slice(0, 15).map((e) => (
                  <Button
                    key={e.id}
                    title={`${e.first_name} (${e.biometric_id || e.emp_code})`}
                    variant={biometricId === (e.biometric_id || e.emp_code) ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 8 }}
                    onPress={() => setBiometricId(e.biometric_id || e.emp_code)}
                  />
                ))}
              </ScrollView>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              {VERIFY_TYPES.map((vt) => (
                <Button
                  key={vt}
                  title={vt}
                  variant={verifyType === vt ? 'primary' : 'outline'}
                  style={{ height: 28, paddingHorizontal: 8 }}
                  onPress={() => setVerifyType(vt)}
                />
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {PUNCH_STATES.map((ps) => (
                <Button
                  key={ps}
                  title={ps}
                  variant={punchState === ps ? 'primary' : 'outline'}
                  style={{ flex: 1, height: 30 }}
                  onPress={() => setPunchState(ps)}
                />
              ))}
            </View>
            <Button title={_t("Send Simulated Punch")} loading={saving} onPress={handleSimulate} />
          </ScrollView>
        </Card>
    </KeyboardModal>
  );
};

export const AttendanceCsvImportModal: React.FC<{
  visible: boolean;
  defaultDate: string;
  onClose: () => void;
  onImported: () => void;
}> = ({ visible, defaultDate, onClose, onImported }) => {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const [parsedRows, setParsedRows] = useState<any[]>([]);
  const [importing, setImporting] = useState(false);

  const handleDownloadTemplate = async () => {
    const csv = `emp_code,date,status,clock_in,clock_out,remarks\nEMP001,${defaultDate},Present,09:25:00,18:35:00,Shift normal\nEMP002,${defaultDate},Late,09:55:00,18:45:00,Traffic delay`;
    await exportCsvContent(`attendance-template-${defaultDate}.csv`, csv);
  };

  const handlePickCsv = async () => {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['text/csv', 'text/plain', 'text/comma-separated-values', '*/*'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || !picked.assets || !picked.assets[0]) return;
      const text = await fetch(picked.assets[0].uri).then((r) => r.text());
      const rows = parseCsvText(text);
      if (rows.length === 0) {
        notify(_t("Parse Error"), _t("No data rows detected in CSV file."));
        return;
      }
      const mapped = rows.map((r, i) => ({
        idx: i + 1,
        emp_code: r.empcode || r.employeecode || r.biometricid || '',
        email: r.email || '',
        date: r.date || defaultDate,
        status: r.status || 'Present',
        clock_in: r.clockin || r.intime || '',
        clock_out: r.clockout || r.outtime || '',
        remarks: r.remarks || '',
      }));
      setParsedRows(mapped);
    } catch {
      notify(_t("Error"), _t("Could not read selected file. Use UTF-8 CSV format."));
    }
  };

  const handleConfirm = async () => {
    const valid = parsedRows.filter((r) => r.emp_code || r.email);
    if (valid.length === 0) {
      notify(_t("Validation"), _t("Each row requires emp_code or email."));
      return;
    }
    setImporting(true);
    try {
      const res = await apiFetch('/hrms/attendance', {
        method: 'POST',
        body: JSON.stringify({ entries: valid, date: defaultDate }),
      });
      if (res.success) {
        notify(_t("Imported"), res.message || `Processed ${valid.length} attendance rows.`);
        setParsedRows([]);
        onImported();
      } else {
        notify(_t("Error"), res.error || 'Import failed.');
      }
    } finally {
      setImporting(false);
    }
  };

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
        <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '88%', paddingBottom: 24, gap: 12 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("CSV / Punch Log Import")}</Text>
            <TouchableOpacity onPress={onClose}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button
              title={_t("Template CSV")}
              variant="outline"
              style={{ flex: 1 }}
              icon={<Download size={14} color={colors.text} />}
              onPress={handleDownloadTemplate}
            />
            <Button
              title={_t("Pick CSV File")}
              style={{ flex: 1 }}
              icon={<Upload size={14} color={colors.primaryText} />}
              onPress={handlePickCsv}
            />
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 6, maxHeight: 260 }}>
            {parsedRows.length === 0 ? (
              <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center', paddingVertical: 18 }}>
                {_t("Upload a CSV containing emp_code, date, status, clock_in, clock_out, remarks.")}
              </Text>
            ) : (
              parsedRows.slice(0, 25).map((r) => (
                <Card key={r.idx} style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 10 }}>
                  <View>
                    <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                      #{r.idx} • {r.emp_code || r.email}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {r.date} • {r.clock_in || '—'} - {r.clock_out || '—'}
                    </Text>
                  </View>
                  <Badge label={r.status} tone="info" />
                </Card>
              ))
            )}
          </ScrollView>

          <Button
            title={`Confirm Import (${parsedRows.filter((r) => r.emp_code || r.email).length} Rows)`}
            disabled={parsedRows.length === 0}
            loading={importing}
            icon={<CheckCircle2 size={15} color={colors.primaryText} />}
            onPress={handleConfirm}
          />
        </Card>
    </KeyboardModal>
  );
};
