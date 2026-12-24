import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import {
  Users,
  Building2,
  Wallet,
  Receipt,
  Plus,
  Download,
  Edit2,
  Trash2,
  Eye,
  X,
  Check,
  ShieldAlert,
  ArrowLeft,
  Calendar,
} from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import { Card, Badge, Button, FieldInput, KeyboardModal, SearchBar } from '../../../src/components/ui/Primitives';
import { DatePickerField } from '../../../src/components/ui/DateTimePickerField';
import { formatMoney, getLocalDateString, getStatusTone } from '../../../src/constants/hrms';
import { confirmAction, exportCsvContent, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

type ContractorTab = 'deployments' | 'vendors' | 'invoices';

const RATE_TYPES = ['Monthly Fixed', 'Daily', 'Hourly'] as const;

export default function HRMSContractorsScreen() {
  const { t: _t } = useI18n();
  const router = useRouter();
  const { user } = useAuth();
  const { colors } = useTheme();
  const currency = user?.currency_symbol || '₹';
  const isAdmin = ['Admin', 'Manager', 'Superadmin'].includes(user?.role || '');

  const [tab, setTab] = useState<ContractorTab>('deployments');
  const [summary, setSummary] = useState<any>({});
  const [deployments, setDeployments] = useState<any[]>([]);
  const [vendors, setVendors] = useState<any[]>([]);
  const [invoices, setInvoices] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [vendorFilter, setVendorFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');

  // Modals
  const [deployModalOpen, setDeployModalOpen] = useState(false);
  const [editingDep, setEditingDep] = useState<any>(null);
  const [depForm, setDepForm] = useState({
    contractor_name: '',
    contractor_code: '',
    vendor_id: '',
    department_id: '',
    designation: 'Contractor',
    work_order_po: '',
    start_date: getLocalDateString(),
    end_date: '',
    billing_rate_type: 'Daily',
    billing_rate: '2000',
    agency_fee_percent: '0',
    status: 'Active',
  });

  const [vendorModalOpen, setVendorModalOpen] = useState(false);
  const [editingVendor, setEditingVendor] = useState<any>(null);
  const [vendorForm, setVendorForm] = useState({
    name: '',
    code: '',
    contact_person: '',
    email: '',
    phone: '',
    gstin: '',
    pan_number: '',
    agency_fee_percent: '8.5',
    billing_terms: 'Net 30',
    status: 'Active',
  });

  const [genInvoiceOpen, setGenInvoiceOpen] = useState(false);
  const [invGenForm, setInvGenForm] = useState({
    vendor_id: '',
    month: String(new Date().getMonth() + 1),
    year: String(new Date().getFullYear()),
  });
  const [viewInvoice, setViewInvoice] = useState<any>(null);
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [sRes, dRes, vRes, iRes, depRes] = await Promise.all([
        apiFetch('/hrms/contractors?action=summary').catch(() => ({ success: false })),
        apiFetch('/hrms/contractors').catch(() => ({ success: false })),
        apiFetch('/hrms/contractors?action=vendors').catch(() => ({ success: false })),
        apiFetch('/hrms/contractors?action=invoices').catch(() => ({ success: false })),
        apiFetch('/hrms/departments').catch(() => ({ success: false })),
      ]);
      if (sRes?.success && sRes.data) setSummary(sRes.data);
      if (dRes?.success && Array.isArray(dRes.data)) setDeployments(dRes.data);
      if (vRes?.success && Array.isArray(vRes.data)) setVendors(vRes.data);
      if (iRes?.success && Array.isArray(iRes.data)) setInvoices(iRes.data);
      if (depRes?.success && Array.isArray(depRes.data)) setDepartments(depRes.data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const filteredDeployments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deployments.filter((d) => {
      if (vendorFilter !== 'All' && String(d.vendor_id) !== vendorFilter) return false;
      if (statusFilter !== 'All' && d.status !== statusFilter) return false;
      if (!q) return true;
      return `${d.contractor_name || ''} ${d.contractor_code || ''} ${d.vendor_name || ''} ${d.designation || ''} ${d.work_order_po || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [deployments, vendorFilter, statusFilter, search]);

  const handleExportRoster = async () => {
    if (filteredDeployments.length === 0) {
      notify(_t("Export"), _t("No contractor deployments to export."));
      return;
    }
    const headers = ['Code', 'Name', 'Agency', 'Department', 'Role', 'PO', 'Rate Type', 'Rate', 'Status'];
    const rows = filteredDeployments.map((d) => [
      d.contractor_code,
      d.contractor_name,
      d.vendor_name,
      d.department_name || '',
      d.designation || '',
      d.work_order_po || '',
      d.billing_rate_type,
      d.billing_rate,
      d.status,
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.map((c) => `"${String(c || '').replace(/"/g, '""')}"`).join(','))].join('\n');
    await exportCsvContent(`contractors-roster-${getLocalDateString()}.csv`, csv);
  };

  const openAddDeployment = () => {
    setEditingDep(null);
    setDepForm({
      contractor_name: '',
      contractor_code: `CON-${Math.floor(100 + Math.random() * 900)}`,
      vendor_id: vendors[0]?.id ? String(vendors[0].id) : '',
      department_id: '',
      designation: 'Contractor',
      work_order_po: '',
      start_date: getLocalDateString(),
      end_date: '',
      billing_rate_type: 'Daily',
      billing_rate: '2000',
      agency_fee_percent: '0',
      status: 'Active',
    });
    setDeployModalOpen(true);
  };

  const openEditDeployment = (d: any) => {
    setEditingDep(d);
    setDepForm({
      contractor_name: d.contractor_name || '',
      contractor_code: d.contractor_code || '',
      vendor_id: d.vendor_id ? String(d.vendor_id) : '',
      department_id: d.department_id ? String(d.department_id) : '',
      designation: d.designation || 'Contractor',
      work_order_po: d.work_order_po || '',
      start_date: d.start_date || getLocalDateString(),
      end_date: d.end_date || '',
      billing_rate_type: d.billing_rate_type || 'Daily',
      billing_rate: String(d.billing_rate || 0),
      agency_fee_percent: String(d.agency_fee_percent || 0),
      status: d.status || 'Active',
    });
    setDeployModalOpen(true);
  };

  const handleSaveDeployment = async () => {
    if (!depForm.contractor_name.trim() || !depForm.vendor_id) {
      notify(_t("Validation"), _t("Contractor Name and Staffing Agency are required."));
      return;
    }
    setSaving(true);
    try {
      const isEdit = Boolean(editingDep?.id);
      const res = await apiFetch('/hrms/contractors', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(isEdit ? { id: editingDep.id } : {}),
          contractor_name: depForm.contractor_name.trim(),
          contractor_code: depForm.contractor_code.trim().toUpperCase(),
          vendor_id: Number(depForm.vendor_id),
          department_id: depForm.department_id ? Number(depForm.department_id) : null,
          designation: depForm.designation.trim() || 'Contractor',
          work_order_po: depForm.work_order_po.trim(),
          start_date: depForm.start_date.trim() || undefined,
          end_date: depForm.end_date.trim() || undefined,
          billing_rate_type: depForm.billing_rate_type,
          billing_rate: parseFloat(depForm.billing_rate) || 0,
          agency_fee_percent: parseFloat(depForm.agency_fee_percent) || 0,
          status: depForm.status,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || 'Deployment saved.');
        setDeployModalOpen(false);
        loadAll();
      } else {
        notify(_t("Error"), res.error || 'Could not save deployment.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleTerminateDep = async (d: any) => {
    const ok = await confirmAction(_t("Terminate Deployment"), `End deployment for ${d.contractor_name}?`, 'Terminate', true);
    if (!ok) return;
    const res = await apiFetch(`/hrms/contractors?id=${d.id}`, { method: 'DELETE' });
    if (res.success) {
      notify(_t("Terminated"), _t("Contractor marked as Terminated."));
      loadAll();
    } else {
      notify(_t("Error"), res.error || 'Failed.');
    }
  };

  const openAddVendor = () => {
    setEditingVendor(null);
    setVendorForm({
      name: '',
      code: '',
      contact_person: '',
      email: '',
      phone: '',
      gstin: '',
      pan_number: '',
      agency_fee_percent: '8.5',
      billing_terms: 'Net 30',
      status: 'Active',
    });
    setVendorModalOpen(true);
  };

  const openEditVendor = (v: any) => {
    setEditingVendor(v);
    setVendorForm({
      name: v.name || '',
      code: v.code || '',
      contact_person: v.contact_person || '',
      email: v.email || '',
      phone: v.phone || '',
      gstin: v.gstin || '',
      pan_number: v.pan_number || '',
      agency_fee_percent: String(v.agency_fee_percent ?? '8.5'),
      billing_terms: v.billing_terms || 'Net 30',
      status: v.status || 'Active',
    });
    setVendorModalOpen(true);
  };

  const handleSaveVendor = async () => {
    if (!vendorForm.name.trim() || !vendorForm.code.trim()) {
      notify(_t("Validation"), _t("Agency Name and Code are required."));
      return;
    }
    setSaving(true);
    try {
      const isEdit = Boolean(editingVendor?.id);
      const res = await apiFetch('/hrms/contractors?action=vendors', {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...(isEdit ? { id: editingVendor.id } : {}),
          ...vendorForm,
          name: vendorForm.name.trim(),
          code: vendorForm.code.trim().toUpperCase(),
          agency_fee_percent: parseFloat(vendorForm.agency_fee_percent) || 8.5,
        }),
      });
      if (res.success) {
        notify(_t("Saved"), res.message || 'Staffing agency saved.');
        setVendorModalOpen(false);
        loadAll();
      } else {
        notify(_t("Error"), res.error || 'Could not save agency.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleGenerateInvoice = async () => {
    if (!invGenForm.vendor_id) {
      notify(_t("Validation"), _t("Select a staffing agency."));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/hrms/contractors?action=generate_invoice', {
        method: 'POST',
        body: JSON.stringify({
          vendor_id: Number(invGenForm.vendor_id),
          month: Number(invGenForm.month),
          year: Number(invGenForm.year),
        }),
      });
      if (res.success) {
        notify(_t("Generated"), res.message || 'Vendor invoice generated.');
        setGenInvoiceOpen(false);
        loadAll();
      } else {
        notify(_t("Error"), res.error || 'Could not generate invoice.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleUpdateInvoiceStatus = async (inv: any, status: 'Approved' | 'Paid') => {
    const res = await apiFetch('/hrms/contractors?action=invoices', {
      method: 'PUT',
      body: JSON.stringify({
        id: inv.id,
        status,
        ...(status === 'Paid' ? { paid_on: getLocalDateString() } : {}),
      }),
    });
    if (res.success) {
      notify(_t("Updated"), `Invoice marked ${status}.`);
      setViewInvoice(null);
      loadAll();
    } else {
      notify(_t("Error"), res.error || 'Could not update invoice.');
    }
  };

  const dueSoonAlerts = useMemo(() => {
    const today = getLocalDateString();
    const expiredOrSoon = deployments.filter((d) => d.status === 'Active' && d.end_date && d.end_date <= today).length;
    return expiredOrSoon + Number(summary.pending_invoices_count || 0);
  }, [deployments, summary.pending_invoices_count]);

  const filteredVendors = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vendors.filter((v) => {
      if (statusFilter === 'Active' && (v.status || 'Active') !== 'Active') return false;
      if (statusFilter === 'Expired' || statusFilter === 'Terminated') {
        if ((v.status || 'Active') === 'Active') return false;
      }
      if (!q) return true;
      return `${v.name || ''} ${v.code || ''} ${v.contact_person || ''} ${v.email || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [vendors, statusFilter, search]);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter((inv) =>
      `${inv.invoice_number || ''} ${inv.vendor_name || ''} ${inv.status || ''}`.toLowerCase().includes(q)
    );
  }, [invoices, search]);

  if (!isAdmin) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, justifyContent: 'center', padding: 20 }}>
        <Card style={{ alignItems: 'center', gap: 12, paddingVertical: 28 }}>
          <ShieldAlert size={36} color={colors.warning} />
          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Restricted Access")}</Text>
          <Text style={{ fontSize: 13, color: colors.textMuted, textAlign: 'center' }}>
            {_t("Contractors & Vendor Management is restricted to HR Admins and Managers.")}
          </Text>
          <Button title={_t("Go to HR Dashboard")} onPress={() => router.replace('/(app)/hrms' as any)} />
        </Card>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 92 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadAll} />}
      >
        {/* Stitch #23 Context Header: <- More | Contractors & Vendors | CSV */}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={() => router.push('/(app)/more' as any)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 4 }}
          >
            <ArrowLeft size={16} color={colors.accent} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.accent }}>{_t("More")}</Text>
          </TouchableOpacity>
          <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text, flex: 1, textAlign: 'center' }} numberOfLines={1}>
            {_t("Contractors & Vendors")}
          </Text>
          {tab === 'deployments' ? (
            <TouchableOpacity
              activeOpacity={0.8}
              onPress={handleExportRoster}
              accessibilityLabel={_t("Export CSV")}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 4,
                paddingHorizontal: 10,
                paddingVertical: 6,
                borderRadius: 9,
                backgroundColor: colors.card,
                borderWidth: 1,
                borderColor: colors.border,
              }}
            >
              <Download size={13} color={colors.text} />
              <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.text }}>{_t("CSV")}</Text>
            </TouchableOpacity>
          ) : (
            <View style={{ width: 52 }} />
          )}
        </View>

        {/* 3-Cell Bauhaus Summary Strip */}
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Card style={{ flex: 1, paddingVertical: 11, paddingHorizontal: 10, gap: 2 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Active")}</Text>
            <Text style={{ fontSize: 20, fontWeight: '800', color: colors.accent, fontVariant: ['tabular-nums'] }}>
              {(summary.active_contractors || 0) + (summary.active_vendors || 0)}
            </Text>
            <Text style={{ fontSize: 10, color: colors.textSubtle }}>{_t("Entities")}</Text>
          </Card>
          <Card style={{ flex: 1, paddingVertical: 11, paddingHorizontal: 10, gap: 2 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textMuted, textTransform: 'uppercase' }}>{_t("Monthly")}</Text>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }} numberOfLines={1} adjustsFontSizeToFit>
              {formatMoney(summary.estimated_monthly_spend || 0, currency)}
            </Text>
            <Text style={{ fontSize: 10, color: colors.textSubtle }}>{_t("Est. Spend")}</Text>
          </Card>
          <Card accentColor={colors.danger} style={{ flex: 1, paddingVertical: 11, paddingHorizontal: 10, gap: 2 }}>
            <Text style={{ fontSize: 10, fontWeight: '700', color: colors.danger, textTransform: 'uppercase' }}>{_t("Due Soon")}</Text>
            <Text style={{ fontSize: 20, fontWeight: '800', color: colors.danger, fontVariant: ['tabular-nums'] }}>
              {dueSoonAlerts}
            </Text>
            <Text style={{ fontSize: 10, color: colors.textSubtle }}>{_t("Alerts")}</Text>
          </Card>
        </View>

        {/* Voice Search Bar */}
        <SearchBar
          value={search}
          onChangeText={setSearch}
          placeholder={_t("Search company, contractor, or category...")}
          speechFieldId="contractors-vendors-search"
        />

        {/* Dual Filter Controls: Section Type Pills + Status Segmented Row */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
          {[
            { key: 'deployments' as const, label: `${_t("Contractors")} (${deployments.length})` },
            { key: 'vendors' as const, label: `${_t("Vendors")} (${vendors.length})` },
            { key: 'invoices' as const, label: `${_t("Invoices")} (${invoices.length})` },
          ].map((pill) => {
            const active = tab === pill.key;
            return (
              <TouchableOpacity
                key={pill.key}
                activeOpacity={0.8}
                onPress={() => setTab(pill.key)}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 999,
                  backgroundColor: active ? colors.accent : colors.card,
                  borderWidth: 1,
                  borderColor: active ? colors.accent : colors.border,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: active ? '#ffffff' : colors.textMuted }}>
                  {pill.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* TAB 1: DEPLOYMENTS */}
        {tab === 'deployments' ? (
          <>
            <View
              style={{
                flexDirection: 'row',
                backgroundColor: colors.cardMuted,
                borderRadius: 10,
                padding: 3,
                borderWidth: 1,
                borderColor: colors.border,
                gap: 3,
              }}
            >
              {['All', 'Active', 'Expired', 'Terminated'].map((st) => {
                const active = statusFilter === st;
                return (
                  <TouchableOpacity
                    key={st}
                    activeOpacity={0.8}
                    onPress={() => setStatusFilter(st)}
                    style={{
                      flex: 1,
                      paddingVertical: 6,
                      borderRadius: 8,
                      alignItems: 'center',
                      backgroundColor: active ? colors.card : 'transparent',
                      borderWidth: active ? 1 : 0,
                      borderColor: colors.border,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: active ? '700' : '600', color: active ? colors.text : colors.textMuted }} numberOfLines={1}>
                      {_t(st)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {vendors.length > 0 ? (
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                <Button
                  title={_t("All Agencies")}
                  variant={vendorFilter === 'All' ? 'primary' : 'outline'}
                  style={{ height: 28, paddingHorizontal: 10 }}
                  onPress={() => setVendorFilter('All')}
                />
                {vendors.map((v) => (
                  <Button
                    key={v.id}
                    title={v.name}
                    variant={vendorFilter === String(v.id) ? 'primary' : 'outline'}
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setVendorFilter(String(v.id))}
                  />
                ))}
              </ScrollView>
            ) : null}

            {filteredDeployments.length === 0 ? (
              <Card>
                <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 18 }}>
                  {_t("No contractor deployments found.")}
                </Text>
              </Card>
            ) : (
              filteredDeployments.map((d) => {
                const isExpired = d.end_date && d.end_date < getLocalDateString() && d.status === 'Active';
                const accentBar = isExpired ? colors.danger : d.status === 'Active' ? colors.accent : colors.border;
                return (
                  <Card key={String(d.id)} accentColor={accentBar} style={{ gap: 10, padding: 14 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Badge label={_t("Contractor")} tone="neutral" />
                        <Badge label={d.contractor_code} tone="info" />
                      </View>
                      <Badge label={isExpired ? _t("Expiring") : d.status} tone={isExpired ? 'danger' : d.status === 'Active' ? 'accent' : getStatusTone(d.status)} />
                    </View>

                    <View>
                      <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }}>{d.contractor_name}</Text>
                      <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                        {d.designation || 'Contractor'} • {d.vendor_name} {d.department_name ? `• ${d.department_name}` : ''}
                      </Text>
                    </View>

                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10, borderRadius: 10, backgroundColor: colors.cardMuted }}>
                      <View style={{ gap: 2 }}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textSubtle, textTransform: 'uppercase' }}>{_t("Billing Rate")}</Text>
                        <Text style={{ fontSize: 13.5, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>
                          {formatMoney(d.billing_rate, currency)} / {d.billing_rate_type}
                        </Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', gap: 2 }}>
                        <Text style={{ fontSize: 10, fontWeight: '700', color: colors.textSubtle, textTransform: 'uppercase' }}>
                          {d.work_order_po ? `PO ${d.work_order_po}` : _t("Contract Term")}
                        </Text>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                          <Calendar size={11} color={colors.textSubtle} />
                          <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.textMuted }}>
                            {d.start_date || '—'} → {d.end_date || 'Ongoing'}
                          </Text>
                        </View>
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
                      <Button
                        title={_t("Edit")}
                        variant="outline"
                        style={{ height: 32, paddingHorizontal: 12 }}
                        icon={<Edit2 size={12} color={colors.text} />}
                        onPress={() => openEditDeployment(d)}
                      />
                      {d.status !== 'Terminated' ? (
                        <Button
                          title={_t("Terminate")}
                          variant="danger"
                          style={{ height: 32, paddingHorizontal: 12 }}
                          icon={<Trash2 size={12} color="#ffffff" />}
                          onPress={() => handleTerminateDep(d)}
                        />
                      ) : null}
                    </View>
                  </Card>
                );
              })
            )}
          </>
        ) : null}

        {/* TAB 2: STAFFING AGENCIES */}
        {tab === 'vendors' ? (
          filteredVendors.length === 0 ? (
            <Card>
              <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 18 }}>
                {_t("No staffing agencies added yet.")}
              </Text>
            </Card>
          ) : (
            filteredVendors.map((v) => (
              <Card key={String(v.id)} accentColor={(v.status || 'Active') === 'Active' ? colors.accent : colors.border} style={{ gap: 10, padding: 14 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Badge label={_t("Vendor")} tone="accent" />
                    <Badge label={v.code} tone="neutral" />
                  </View>
                  <Badge label={v.status || 'Active'} tone={(v.status || 'Active') === 'Active' ? 'accent' : getStatusTone(v.status)} />
                </View>
                <View>
                  <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }}>{v.name}</Text>
                  <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
                    {_t("Fee:")} {v.agency_fee_percent || 8.5}{_t("% • Deployed:")} {v.deployed_count || 0} {_t("• Terms:")} {v.billing_terms || 'Net 30'}
                  </Text>
                </View>
                <View style={{ padding: 10, borderRadius: 10, backgroundColor: colors.cardMuted, gap: 2 }}>
                  <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                    {_t("Contact:")} {v.contact_person || '—'} • {v.email || '—'} • {v.phone || '—'}
                  </Text>
                  {v.gstin || v.pan_number ? (
                    <Text style={{ fontSize: 11, color: colors.textSubtle }}>
                      {_t("GSTIN:")} {v.gstin || '—'} {_t("• PAN:")} {v.pan_number || '—'}
                    </Text>
                  ) : null}
                </View>
                <View style={{ flexDirection: 'row', justifyContent: 'flex-end' }}>
                  <Button
                    title={_t("Edit Agency")}
                    variant="outline"
                    style={{ height: 32, paddingHorizontal: 12 }}
                    icon={<Edit2 size={12} color={colors.text} />}
                    onPress={() => openEditVendor(v)}
                  />
                </View>
              </Card>
            ))
          )
        ) : null}

        {/* TAB 3: BILLING & INVOICES */}
        {tab === 'invoices' ? (
          filteredInvoices.length === 0 ? (
            <Card>
              <Text style={{ textAlign: 'center', fontSize: 13, color: colors.textMuted, paddingVertical: 18 }}>
                {_t("No contractor invoices generated yet.")}
              </Text>
            </Card>
          ) : (
            filteredInvoices.map((inv) => (
              <Card key={String(inv.id)} accentColor={inv.status === 'Paid' ? colors.accent : colors.danger} style={{ gap: 10, padding: 14 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text }}>{inv.invoice_number}</Text>
                    <Text style={{ fontSize: 11.5, color: colors.textMuted, marginTop: 1 }}>
                      {inv.vendor_name} {_t("• Period")} {inv.billing_month}/{inv.billing_year} • {inv.contractor_count} {_t("staff")}
                    </Text>
                  </View>
                  <Badge label={inv.status} tone={inv.status === 'Paid' ? 'accent' : getStatusTone(inv.status)} />
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 10, borderRadius: 10, backgroundColor: colors.cardMuted }}>
                  <Text style={{ fontSize: 12, color: colors.textMuted }}>
                    {_t("Base:")} {formatMoney(inv.base_payout, currency)} {_t("+ Margin:")} {formatMoney(inv.agency_margin, currency)}
                  </Text>
                  <Text style={{ fontSize: 15, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>
                    {formatMoney(inv.net_payable, currency)}
                  </Text>
                </View>

                <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 6 }}>
                  <Button
                    title={_t("Details")}
                    variant="outline"
                    style={{ height: 32, paddingHorizontal: 10 }}
                    icon={<Eye size={12} color={colors.text} />}
                    onPress={() => setViewInvoice(inv)}
                  />
                  {inv.status === 'Draft' ? (
                    <Button
                      title={_t("Approve")}
                      style={{ height: 32, paddingHorizontal: 12, backgroundColor: colors.accent }}
                      onPress={() => handleUpdateInvoiceStatus(inv, 'Approved')}
                    />
                  ) : null}
                  {inv.status === 'Approved' ? (
                    <Button
                      title={_t("Mark Paid")}
                      style={{ height: 32, paddingHorizontal: 12, backgroundColor: colors.accent }}
                      icon={<Check size={12} color="#ffffff" />}
                      onPress={() => handleUpdateInvoiceStatus(inv, 'Paid')}
                    />
                  ) : null}
                </View>
              </Card>
            ))
          )
        ) : null}
      </ScrollView>

      {/* Stitch #23 Sticky Bottom Primary CTA */}
      <View
        style={{
          paddingHorizontal: 16,
          paddingVertical: 10,
          backgroundColor: colors.card,
          borderTopWidth: 1,
          borderTopColor: colors.border,
        }}
      >
        <Button
          title={
            tab === 'deployments'
              ? _t("Add Contractor / Deployment")
              : tab === 'vendors'
              ? _t("Add Staffing Vendor")
              : _t("Generate Contractor Invoice")
          }
          style={{ height: 46, backgroundColor: colors.accent }}
          icon={<Plus size={16} color="#ffffff" />}
          onPress={() => {
            if (tab === 'deployments') openAddDeployment();
            else if (tab === 'vendors') openAddVendor();
            else {
              setInvGenForm({
                vendor_id: vendors[0]?.id ? String(vendors[0].id) : '',
                month: String(new Date().getMonth() + 1),
                year: String(new Date().getFullYear()),
              });
              setGenInvoiceOpen(true);
            }
          }}
        />
      </View>

      {/* Deploy / Edit Contractor Modal */}
      <KeyboardModal visible={deployModalOpen} onRequestClose={() => setDeployModalOpen(false)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {editingDep ? _t("Edit Deployment") : _t("Deploy Contractor")}
              </Text>
              <TouchableOpacity onPress={() => setDeployModalOpen(false)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 20 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("STAFFING AGENCY *")}</Text>
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {vendors.map((v) => (
                  <Button
                    key={v.id}
                    title={v.name}
                    variant={depForm.vendor_id === String(v.id) ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => setDepForm((p) => ({ ...p, vendor_id: String(v.id) }))}
                  />
                ))}
              </ScrollView>

              <FieldInput
                label={_t("Contractor Name *")}
                value={depForm.contractor_name}
                onChangeText={(v) => setDepForm((p) => ({ ...p, contractor_name: v }))}
              />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Code *")}
                    value={depForm.contractor_code}
                    onChangeText={(v) => setDepForm((p) => ({ ...p, contractor_code: v }))}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Work Order PO")}
                    value={depForm.work_order_po}
                    onChangeText={(v) => setDepForm((p) => ({ ...p, work_order_po: v }))}
                  />
                </View>
              </View>
              <FieldInput
                label={_t("Role / Designation")}
                value={depForm.designation}
                onChangeText={(v) => setDepForm((p) => ({ ...p, designation: v }))}
              />

              {departments.length > 0 ? (
                <>
                  <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("DEPARTMENT")}</Text>
                  <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {departments.map((d) => (
                      <Button
                        key={d.id}
                        title={d.name}
                        variant={depForm.department_id === String(d.id) ? 'primary' : 'outline'}
                        style={{ height: 28, paddingHorizontal: 10 }}
                        onPress={() => setDepForm((p) => ({ ...p, department_id: String(d.id) }))}
                      />
                    ))}
                  </ScrollView>
                </>
              ) : null}

              <Text style={{ fontSize: 11, fontWeight: '700', color: colors.textMuted }}>{_t("BILLING RATE TYPE")}</Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {RATE_TYPES.map((rt) => (
                  <Button
                    key={rt}
                    title={rt}
                    variant={depForm.billing_rate_type === rt ? 'primary' : 'outline'}
                    style={{ flex: 1, height: 32, paddingHorizontal: 4 }}
                    onPress={() => setDepForm((p) => ({ ...p, billing_rate_type: rt }))}
                  />
                ))}
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Billing Rate")}
                    value={depForm.billing_rate}
                    onChangeText={(v) => setDepForm((p) => ({ ...p, billing_rate: v }))}
                    keyboardType="numeric"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Agency Fee %")}
                    value={depForm.agency_fee_percent}
                    onChangeText={(v) => setDepForm((p) => ({ ...p, agency_fee_percent: v }))}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>

              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <DatePickerField
                    label={_t("Start Date")}
                    value={depForm.start_date}
                    onChange={(v) => setDepForm((p) => ({ ...p, start_date: v }))}
                    clearable
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <DatePickerField
                    label={_t("End Date")}
                    value={depForm.end_date}
                    onChange={(v) => setDepForm((p) => ({ ...p, end_date: v }))}
                    clearable
                  />
                </View>
              </View>

              <Button title={_t("Save Deployment")} loading={saving} onPress={handleSaveDeployment} />
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* Add / Edit Vendor Modal */}
      <KeyboardModal visible={vendorModalOpen} onRequestClose={() => setVendorModalOpen(false)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {editingVendor ? _t("Edit Agency") : _t("Add Staffing Agency")}
              </Text>
              <TouchableOpacity onPress={() => setVendorModalOpen(false)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 10, paddingBottom: 20 }}>
              <FieldInput label={_t("Agency Name *")} value={vendorForm.name} onChangeText={(v) => setVendorForm((p) => ({ ...p, name: v }))} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput label={_t("Code *")} value={vendorForm.code} onChangeText={(v) => setVendorForm((p) => ({ ...p, code: v }))} />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("Agency Fee %")}
                    value={vendorForm.agency_fee_percent}
                    onChangeText={(v) => setVendorForm((p) => ({ ...p, agency_fee_percent: v }))}
                    keyboardType="decimal-pad"
                  />
                </View>
              </View>
              <FieldInput
                label={_t("Contact Person")}
                value={vendorForm.contact_person}
                onChangeText={(v) => setVendorForm((p) => ({ ...p, contact_person: v }))}
              />
              <FieldInput
                label={_t("Email")}
                value={vendorForm.email}
                onChangeText={(v) => setVendorForm((p) => ({ ...p, email: v }))}
                autoCapitalize="none"
              />
              <FieldInput label={_t("Phone")} value={vendorForm.phone} onChangeText={(v) => setVendorForm((p) => ({ ...p, phone: v }))} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <View style={{ flex: 1 }}>
                  <FieldInput label={_t("GSTIN")} value={vendorForm.gstin} onChangeText={(v) => setVendorForm((p) => ({ ...p, gstin: v }))} />
                </View>
                <View style={{ flex: 1 }}>
                  <FieldInput
                    label={_t("PAN Number")}
                    value={vendorForm.pan_number}
                    onChangeText={(v) => setVendorForm((p) => ({ ...p, pan_number: v }))}
                  />
                </View>
              </View>
              <Button title={_t("Save Agency")} loading={saving} onPress={handleSaveVendor} />
            </ScrollView>
          </Card>
      </KeyboardModal>

      {/* Generate Invoice Modal */}
      <KeyboardModal visible={genInvoiceOpen} onRequestClose={() => setGenInvoiceOpen(false)} align="center">
          <Card style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Generate Vendor Invoice")}</Text>
              <TouchableOpacity onPress={() => setGenInvoiceOpen(false)}>
                <X size={18} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {vendors.map((v) => (
                <Button
                  key={v.id}
                  title={v.name}
                  variant={invGenForm.vendor_id === String(v.id) ? 'primary' : 'outline'}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={() => setInvGenForm((p) => ({ ...p, vendor_id: String(v.id) }))}
                />
              ))}
            </ScrollView>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={_t("Month (1-12)")}
                  value={invGenForm.month}
                  onChangeText={(v) => setInvGenForm((p) => ({ ...p, month: v }))}
                  keyboardType="numeric"
                />
              </View>
              <View style={{ flex: 1 }}>
                <FieldInput
                  label={_t("Year")}
                  value={invGenForm.year}
                  onChangeText={(v) => setInvGenForm((p) => ({ ...p, year: v }))}
                  keyboardType="numeric"
                />
              </View>
            </View>
            <Button title={_t("Generate Invoice")} loading={saving} onPress={handleGenerateInvoice} />
          </Card>
      </KeyboardModal>

      {/* View Invoice Details Modal */}
      <KeyboardModal visible={Boolean(viewInvoice)} onRequestClose={() => setViewInvoice(null)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '85%', paddingBottom: 24, gap: 10 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View>
                <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{viewInvoice?.invoice_number}</Text>
                <Text style={{ fontSize: 11, color: colors.textMuted }}>{viewInvoice?.vendor_name}</Text>
              </View>
              <TouchableOpacity onPress={() => setViewInvoice(null)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 8 }}>
              {(viewInvoice?.items || []).map((it: any, idx: number) => (
                <View key={idx} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                  <Text style={{ fontSize: 12, color: colors.text }}>
                    {it.contractor_name} ({it.days_worked}d × {formatMoney(it.rate_per_unit, currency)})
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>
                    {formatMoney(it.total_amount, currency)}
                  </Text>
                </View>
              ))}
              <Card style={{ backgroundColor: colors.cardMuted, gap: 4 }}>
                <Text style={{ fontSize: 12, color: colors.text }}>{_t("Base Payout:")} {formatMoney(viewInvoice?.base_payout, currency)}</Text>
                <Text style={{ fontSize: 12, color: colors.text }}>{_t("Agency Margin:")} {formatMoney(viewInvoice?.agency_margin, currency)}</Text>
                <Text style={{ fontSize: 12, color: colors.text }}>{_t("GST (18%): +")}{formatMoney(viewInvoice?.tax_amount, currency)}</Text>
                <Text style={{ fontSize: 12, color: colors.danger }}>{_t("TDS (2%): -")}{formatMoney(viewInvoice?.tds_amount, currency)}</Text>
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.success, marginTop: 4 }}>
                  {_t("Net Payable:")} {formatMoney(viewInvoice?.net_payable, currency)}
                </Text>
              </Card>
            </ScrollView>
          </Card>
      </KeyboardModal>
    </View>
  );
}
