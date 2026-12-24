import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  ScrollView,
  TouchableOpacity,
  Switch,
} from 'react-native';
import {
  TrendingUp,
  CreditCard,
  History,
  Trash2,
  X,
  Plus,
} from 'lucide-react-native';
import { apiFetch } from '../../../src/api/client';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';
import {
  Card,
  Badge,
  Button,
  FieldInput,
  KpiCard,
  KeyboardModal,
  SearchBar,
} from '../../../src/components/ui/Primitives';
import { DatePickerField } from '../../../src/components/ui/DateTimePickerField';
import {
  normalizeStage,
  getLeadPhone,
  getLeadValue,
  formatMoney,
  subscribeLeadSaved,
} from '../../../src/constants/leads';
import { LeadDetailSheetModal } from '../../../src/components/leads/LeadDetailSheetModal';
import { confirmAction, notify } from '../../../src/utils/feedback';
import { useI18n } from '../../../src/i18n/I18nContext';

const SALES_STATUSES = ['Pending', 'In Progress', 'Delivered', 'Cancelled', 'Sales Done'];
const PAYMENT_METHODS = ['Bank Transfer', 'UPI', 'Credit Card', 'Cash', 'Cheque'];
type SalesFilterChip = 'All' | 'Sales Done' | 'In Progress' | 'Delivered' | 'Pending Dues';

function getInitials(name?: string | null): string {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'UN';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function ClosedDealsScreen() {
  const { t: _t } = useI18n();
  const { user } = useAuth();
  const { colors } = useTheme();
  const isSA = user?.role === 'Sales Associate' || user?.role === 'Employee';
  const currency = user?.currency_symbol || '₹';

  const [deals, setDeals] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<SalesFilterChip>('All');
  const [loading, setLoading] = useState(true);

  // Timeline drawer
  const [logLead, setLogLead] = useState<any>(null);

  // Finalize & Payments Modal
  const [finalizeDeal, setFinalizeDeal] = useState<any>(null);
  const [installments, setInstallments] = useState<any[]>([]);
  const [loadingPayments, setLoadingPayments] = useState(false);

  const [salesStatus, setSalesStatus] = useState('Pending');
  const [fulfillRemarks, setFulfillRemarks] = useState('');
  const [notifyFulfillmentEmail, setNotifyFulfillmentEmail] = useState(false);
  const [savingFulfillment, setSavingFulfillment] = useState(false);

  // New Payment Installment Form
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('Bank Transfer');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payRef, setPayRef] = useState('');
  const [payRemarks, setPayRemarks] = useState('');
  const [sendReceiptEmail, setSendReceiptEmail] = useState(true);
  const [savingPayment, setSavingPayment] = useState(false);

  const loadDeals = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch('/leads');
      if (res.success && Array.isArray(res.data)) {
        const closed = res.data.filter((l: any) => normalizeStage(l.status) === 'Closed');
        setDeals(closed);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDeals();
  }, [loadDeals]);

  useEffect(() => subscribeLeadSaved(loadDeals), [loadDeals]);

  const loadInstallments = async (leadId: number) => {
    setLoadingPayments(true);
    try {
      const res = await apiFetch(`/payments?lead_id=${leadId}`);
      if (res.success && Array.isArray(res.data)) setInstallments(res.data);
    } catch {
      // ignore
    } finally {
      setLoadingPayments(false);
    }
  };

  const openFinalizeModal = (deal: any) => {
    setFinalizeDeal(deal);
    setSalesStatus(deal.sales_status || 'Pending');
    setFulfillRemarks(deal.finalization_remarks || '');
    setNotifyFulfillmentEmail(false);
    setPayAmount('');
    setPayMethod('Bank Transfer');
    setPayDate(new Date().toISOString().slice(0, 10));
    setPayRef('');
    setPayRemarks('');
    setSendReceiptEmail(true);
    loadInstallments(deal.id);
  };

  const kpis = useMemo(() => {
    let totalRev = 0;
    let received = 0;
    let completed = 0;
    deals.forEach((d) => {
      totalRev += getLeadValue(d);
      received += parseFloat(String(d.received_payment ?? 0)) || 0;
      if (d.sales_status === 'Sales Done') completed++;
    });
    const collectionPct = totalRev > 0 ? Math.min(100, Math.round((received / totalRev) * 100)) : 0;
    return {
      totalRev,
      received,
      outstanding: Math.max(0, totalRev - received),
      completed,
      collectionPct,
    };
  }, [deals]);

  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    return deals.filter((d) => {
      const val = getLeadValue(d);
      const paid = parseFloat(String(d.received_payment ?? 0)) || 0;
      const due = Math.max(0, val - paid);
      const st = d.sales_status || 'Pending';

      if (statusFilter === 'Sales Done' && st !== 'Sales Done') return false;
      if (statusFilter === 'In Progress' && st !== 'In Progress') return false;
      if (statusFilter === 'Delivered' && st !== 'Delivered') return false;
      if (statusFilter === 'Pending Dues' && due <= 0.01) return false;

      if (!q) return true;
      return `${d.name || ''} ${d.company_name || ''} ${d.email || ''} ${getLeadPhone(d)} ${d.source || ''} ${d.agent || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [deals, search, statusFilter]);

  const dealTotalValue = getLeadValue(finalizeDeal);
  const dealTotalCollected = installments.reduce((s, p) => s + (parseFloat(p.amount) || 0), 0);
  const dealDueBalance = Math.max(0, dealTotalValue - dealTotalCollected);
  const isLockedForSA = isSA && finalizeDeal?.sales_status === 'Sales Done';

  const handleSaveFulfillment = async () => {
    if (!finalizeDeal) return;
    setSavingFulfillment(true);
    try {
      const res = await apiFetch('/leads', {
        method: 'PUT',
        body: JSON.stringify({
          id: finalizeDeal.id,
          sales_status: salesStatus,
          finalization_remarks: fulfillRemarks.trim(),
        }),
      });
      if (res.success) {
        if (notifyFulfillmentEmail && finalizeDeal.email) {
          await apiFetch('/send-lead-email', {
            method: 'POST',
            body: JSON.stringify({
              action: 'send_to_lead',
              lead_id: finalizeDeal.id,
              template_key: 'sales_fulfillment_update',
              sales_status: salesStatus,
              remarks: fulfillRemarks.trim(),
              currency_symbol: currency,
            }),
          }).catch(() => {});
        }
        notify(_t("Updated"), _t("Fulfillment status updated."));
        setFinalizeDeal((p: any) => ({ ...p, sales_status: salesStatus, finalization_remarks: fulfillRemarks }));
        loadDeals();
      } else {
        notify(_t("Error"), res.error || 'Could not update fulfillment status.');
      }
    } catch {
      notify(_t("Error"), _t("Network error."));
    } finally {
      setSavingFulfillment(false);
    }
  };

  const handleAddPayment = async () => {
    if (!finalizeDeal) return;
    const amt = parseFloat(payAmount);
    if (!amt || amt <= 0) {
      notify(_t("Validation"), _t("Enter a valid payment amount greater than zero."));
      return;
    }
    if (!payRef.trim()) {
      notify(_t("Validation"), _t("Transaction reference / receipt ID is required."));
      return;
    }
    setSavingPayment(true);
    try {
      const res = await apiFetch('/payments', {
        method: 'POST',
        body: JSON.stringify({
          lead_id: finalizeDeal.id,
          amount: amt,
          payment_method: payMethod,
          payment_date: payDate,
          transaction_reference: payRef.trim(),
          remarks: payRemarks.trim(),
          currency_symbol: currency,
        }),
      });
      if (res.success) {
        if (sendReceiptEmail && finalizeDeal.email) {
          await apiFetch('/send-lead-email', {
            method: 'POST',
            body: JSON.stringify({
              action: 'send_to_lead',
              lead_id: finalizeDeal.id,
              template_key: 'payment_receipt',
              amount: amt,
              payment_method: payMethod,
              transaction_reference: payRef.trim(),
              payment_date: payDate,
              currency_symbol: currency,
            }),
          }).catch(() => {});
        }
        notify(_t("Recorded"), res.message || 'Installment recorded.');
        setPayAmount('');
        setPayRef('');
        setPayRemarks('');
        await loadInstallments(finalizeDeal.id);
        loadDeals();
      } else {
        notify(_t("Error"), res.error || 'Could not record payment.');
      }
    } catch {
      notify(_t("Error"), _t("Network error."));
    } finally {
      setSavingPayment(false);
    }
  };

  const handleDeletePayment = async (p: any) => {
    const ok = await confirmAction(_t("Remove Installment"), `Delete payment of ${formatMoney(p.amount, currency)}?`, 'Remove', true);
    if (!ok) return;
    try {
      const res = await apiFetch(`/payments?id=${p.id}`, { method: 'DELETE' });
      if (res.success && finalizeDeal) {
        notify(_t("Deleted"), _t("Installment removed."));
        await loadInstallments(finalizeDeal.id);
        loadDeals();
      } else {
        notify(_t("Error"), res.error || 'Could not delete payment.');
      }
    } catch {
      notify(_t("Error"), _t("Network error."));
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={filtered}
        keyExtractor={(d) => String(d.id)}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadDeals} />}
        contentContainerStyle={{ padding: 16, gap: 12, paddingBottom: 88 }}
        ListHeaderComponent={
          <View style={{ gap: 12 }}>
            {/* Stitch 13 Hero Revenue Bento Card */}
            <Card accentColor={colors.primary} style={{ gap: 14, padding: 16, borderRadius: 16 }}>
              <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                <View style={{ gap: 3 }}>
                  <Text style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.8, color: colors.textSubtle, textTransform: 'uppercase' }}>
                    {_t("CLOSED REVENUE")}
                  </Text>
                  <Text style={{ fontSize: 25, fontWeight: '800', color: colors.text, letterSpacing: -0.6 }}>
                    {formatMoney(kpis.totalRev, currency)}
                  </Text>
                </View>
                <View
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: colors.cardMuted,
                    borderWidth: 1,
                    borderColor: colors.borderSubtle,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <TrendingUp size={17} color={colors.text} />
                </View>
              </View>

              {/* Collected vs Outstanding Dual Split Boxes */}
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <View
                  style={{
                    flex: 1,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderRadius: 12,
                    backgroundColor: colors.accentBg,
                    borderWidth: 1,
                    borderColor: colors.accentBorder,
                    gap: 3,
                  }}
                >
                  <Text style={{ fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: colors.accent, textTransform: 'uppercase' }}>
                    {_t("COLLECTED")}
                  </Text>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: colors.accent }}>
                    {formatMoney(kpis.received, currency)}
                  </Text>
                </View>

                <View
                  style={{
                    flex: 1,
                    paddingHorizontal: 12,
                    paddingVertical: 10,
                    borderRadius: 12,
                    backgroundColor: colors.dangerBg,
                    borderWidth: 1,
                    borderColor: colors.dangerBorder,
                    gap: 3,
                  }}
                >
                  <Text style={{ fontSize: 10, fontWeight: '700', letterSpacing: 0.7, color: colors.danger, textTransform: 'uppercase' }}>
                    {_t("OUTSTANDING")}
                  </Text>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: colors.danger }}>
                    {formatMoney(kpis.outstanding, currency)}
                  </Text>
                </View>
              </View>

              {/* Collection Rate Progress Track */}
              <View style={{ gap: 6 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted }}>
                    {_t("Collection Rate")}
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: colors.text }}>
                    {`${kpis.collectionPct}% ${_t("Collected")}`}
                  </Text>
                </View>
                <View style={{ height: 7, borderRadius: 4, backgroundColor: colors.cardMuted, overflow: 'hidden' }}>
                  <View
                    style={{
                      width: `${kpis.collectionPct}%`,
                      height: '100%',
                      backgroundColor: colors.accent,
                      borderRadius: 4,
                    }}
                  />
                </View>
              </View>
            </Card>

            {/* Voice-Enabled Search Bar */}
            <SearchBar
              value={search}
              onChangeText={setSearch}
              placeholder={_t("Search won deals, invoices...")}
              speechFieldId="crm-sales-search"
            />

            {/* Status Filter Pills */}
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {(
                [
                  { key: 'All', label: `${_t('All')} (${deals.length})` },
                  { key: 'Sales Done', label: _t('Sales Done') },
                  { key: 'In Progress', label: _t('In Progress') },
                  { key: 'Delivered', label: _t('Delivered') },
                  { key: 'Pending Dues', label: _t('Pending Dues') },
                ] as { key: SalesFilterChip; label: string }[]
              ).map((chip) => {
                const active = statusFilter === chip.key;
                return (
                  <TouchableOpacity
                    key={chip.key}
                    onPress={() => setStatusFilter(chip.key)}
                    activeOpacity={0.8}
                    style={{
                      paddingHorizontal: 13,
                      paddingVertical: 7.5,
                      borderRadius: 999,
                      borderWidth: 1,
                      borderColor: active ? colors.primary : colors.border,
                      backgroundColor: active ? colors.primary : colors.card,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: active ? colors.primaryText : colors.text }}>
                      {chip.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        }
        ListEmptyComponent={
          <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
            <Text style={{ fontSize: 13, color: colors.textMuted }}>
              {loading ? _t("Loading closed-won deals...") : _t("No closed deals found.")}
            </Text>
          </Card>
        }
        renderItem={({ item: d }) => {
          const val = getLeadValue(d);
          const paid = parseFloat(String(d.received_payment ?? 0)) || 0;
          const due = Math.max(0, val - paid);
          const paidPct = val > 0 ? Math.min(100, Math.round((paid / val) * 100)) : paid > 0 ? 100 : 0;
          const fulfillStatus = d.sales_status || 'Pending';
          const isFullyPaid = due <= 0.01 && val > 0;
          const repLabel = !isSA ? d.agent || 'Unassigned' : d.source || 'Direct';

          return (
            <Card style={{ gap: 11, padding: 15, borderRadius: 15 }}>
              {/* Title & Fulfillment/Payment Pill */}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                <Text style={{ flex: 1, fontSize: 16, fontWeight: '800', color: colors.text, letterSpacing: -0.2 }} numberOfLines={2}>
                  {d.company_name || d.name}
                </Text>
                <Badge
                  label={isFullyPaid ? `${_t(fulfillStatus)} • 100%` : _t(fulfillStatus)}
                  tone={isFullyPaid || fulfillStatus === 'Sales Done' || fulfillStatus === 'Delivered' ? 'success' : 'info'}
                />
              </View>

              {/* Financial Line: Value • Collected • Due */}
              <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
                <Text style={{ fontSize: 14, fontWeight: '800', color: colors.text }}>
                  {formatMoney(val, currency)}
                </Text>
                <Text style={{ fontSize: 12, color: colors.textSubtle }}>•</Text>
                {isFullyPaid ? (
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.success }}>
                    {_t("Fully Settled")}
                  </Text>
                ) : (
                  <>
                    <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.textMuted }}>
                      {`${_t("Collected")} ${formatMoney(paid, currency)}`}
                    </Text>
                    {due > 0.01 ? (
                      <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.danger }}>
                        {`(${formatMoney(due, currency)} ${_t("due")})`}
                      </Text>
                    ) : null}
                  </>
                )}
              </View>

              {/* Individual Payment Progress Bar */}
              <View style={{ gap: 5 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 11.5, fontWeight: '600', color: colors.textMuted }}>
                    {_t("Payment Progress")}
                  </Text>
                  <Text style={{ fontSize: 11.5, fontWeight: '800', color: isFullyPaid ? colors.success : colors.accent }}>
                    {paidPct}%
                  </Text>
                </View>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.cardMuted, overflow: 'hidden' }}>
                  <View
                    style={{
                      width: `${paidPct}%`,
                      height: '100%',
                      backgroundColor: isFullyPaid ? colors.success : colors.accent,
                      borderRadius: 3,
                    }}
                  />
                </View>
              </View>

              {/* Rep Initials Row */}
              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
                  <View
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: 12,
                      backgroundColor: colors.cardMuted,
                      borderWidth: 1,
                      borderColor: colors.borderSubtle,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Text style={{ fontSize: 10, fontWeight: '800', color: colors.text }}>
                      {getInitials(repLabel)}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.textMuted }} numberOfLines={1}>
                    {`${getInitials(repLabel)} • ${repLabel}`}
                  </Text>
                </View>
              </View>

              {d.finalization_remarks ? (
                <Text style={{ fontSize: 11.5, color: colors.textSubtle }} numberOfLines={2}>
                  {d.finalization_remarks}
                </Text>
              ) : null}

              {/* Thin Divider + Clean Action Footer */}
              <View style={{ height: 1, backgroundColor: colors.borderSubtle }} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <TouchableOpacity
                  onPress={() => setLogLead(d)}
                  activeOpacity={0.78}
                  style={{
                    flex: 1,
                    height: 36,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: colors.border,
                    backgroundColor: colors.card,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                  }}
                >
                  <History size={14} color={colors.textMuted} />
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{_t("Sale Log")}</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => openFinalizeModal(d)}
                  activeOpacity={0.82}
                  style={{
                    flex: 1.2,
                    height: 36,
                    borderRadius: 10,
                    backgroundColor: due > 0.01 ? colors.accent : colors.primary,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    paddingHorizontal: 10,
                  }}
                >
                  <CreditCard size={14} color={due > 0.01 ? '#FFFFFF' : colors.primaryText} />
                  <Text
                    style={{
                      fontSize: 12.5,
                      fontWeight: '700',
                      color: due > 0.01 ? '#FFFFFF' : colors.primaryText,
                    }}
                    numberOfLines={1}
                  >
                    {due > 0.01 ? `${_t("Collect")} ${formatMoney(due, currency)}` : _t("Manage Sale")}
                  </Text>
                </TouchableOpacity>
              </View>
            </Card>
          );
        }}
      />

      {/* Sale Log Drawer */}
      <LeadDetailSheetModal
        visible={Boolean(logLead)}
        lead={logLead}
        onClose={() => setLogLead(null)}
        onEdit={() => {}}
        onOpenStageTransition={() => {}}
        onOpenAi={() => {}}
        onOpenProposal={() => {}}
        onOpenConvert={() => {}}
        onRefreshLeadList={loadDeals}
      />

      {/* Finalize Sale & Installments Modal */}
      <KeyboardModal
        visible={Boolean(finalizeDeal)}
        onRequestClose={() => setFinalizeDeal(null)}
      >
        <Card style={{ width: '100%', borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '92%', paddingBottom: 24 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                {_t("Finalize Sale:")} {finalizeDeal?.name}
              </Text>
              <Text style={{ fontSize: 11, color: colors.textSubtle }}>{_t("Fulfillment & Installment Collections")}</Text>
            </View>
            <TouchableOpacity onPress={() => setFinalizeDeal(null)}>
              <X size={20} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 20 }}>
            {/* Financial Breakdown */}
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <KpiCard label={_t("Deal Value")} value={formatMoney(dealTotalValue, currency)} />
              <KpiCard label={_t("Collected")} value={formatMoney(dealTotalCollected, currency)} />
              <KpiCard label={_t("Due")} value={formatMoney(dealDueBalance, currency)} />
            </View>

            {/* Fulfillment Status Form */}
            <Card style={{ gap: 10, backgroundColor: colors.cardMuted }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{_t("Deal Execution & Delivery")}</Text>
              {isLockedForSA ? (
                <Badge label="Locked: Sales Done verified by Admin" tone="success" />
              ) : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {SALES_STATUSES.map((st) => (
                  <Button
                    key={st}
                    title={st}
                    disabled={isLockedForSA}
                    variant={salesStatus === st ? 'primary' : 'outline'}
                    style={{ height: 30, paddingHorizontal: 10 }}
                    onPress={() => setSalesStatus(st)}
                  />
                ))}
              </View>
              <FieldInput
                label={_t("Fulfillment Notes")}
                value={fulfillRemarks}
                onChangeText={setFulfillRemarks}
                editable={!isLockedForSA}
                multiline
              />
              {finalizeDeal?.email && !isLockedForSA ? (
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 11, color: colors.textMuted, flex: 1 }}>
                    {_t("Send fulfillment update email")}
                  </Text>
                  <Switch value={notifyFulfillmentEmail} onValueChange={setNotifyFulfillmentEmail} />
                </View>
              ) : null}
              {!isLockedForSA ? (
                <Button
                  title="Save Fulfillment Status"
                  loading={savingFulfillment}
                  onPress={handleSaveFulfillment}
                />
              ) : null}
            </Card>

            {/* Payment Installments History */}
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>
              {_t("Payment Installments (")}{installments.length})
            </Text>
            {loadingPayments ? (
              <Text style={{ fontSize: 12, color: colors.textMuted }}>{_t("Loading installments...")}</Text>
            ) : installments.length === 0 ? (
              <Text style={{ fontSize: 12, color: colors.textMuted }}>{_t("No installments recorded yet.")}</Text>
            ) : (
              installments.map((p) => (
                <Card key={p.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: colors.success }}>
                      {formatMoney(p.amount, currency)} • {p.payment_method}
                    </Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {_t("Ref:")} {p.transaction_reference} • {p.payment_date}
                    </Text>
                    {p.remarks ? <Text style={{ fontSize: 11, color: colors.textSubtle }}>{p.remarks}</Text> : null}
                  </View>
                  {!isSA ? (
                    <TouchableOpacity onPress={() => handleDeletePayment(p)} style={{ padding: 6 }}>
                      <Trash2 size={16} color={colors.danger} />
                    </TouchableOpacity>
                  ) : null}
                </Card>
              ))
            )}

            {/* Add Installment Form */}
            {dealDueBalance > 0.01 && !isLockedForSA ? (
              <Card style={{ gap: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{_t("Record Installment")}</Text>
                  <Button
                    title="Pay Full Due"
                    variant="outline"
                    style={{ height: 28, paddingHorizontal: 10 }}
                    onPress={() => setPayAmount(String(dealDueBalance))}
                  />
                </View>

                <FieldInput
                  label={`Amount (${currency}) *`}
                  value={payAmount}
                  onChangeText={setPayAmount}
                  keyboardType="decimal-pad"
                  placeholder="0.00"
                />

                <Text style={{ fontSize: 12, fontWeight: '600', color: colors.textMuted }}>{_t("Payment Method")}</Text>
                <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {PAYMENT_METHODS.map((pm) => (
                    <Button
                      key={pm}
                      title={pm}
                      variant={payMethod === pm ? 'primary' : 'outline'}
                      style={{ height: 30, paddingHorizontal: 10 }}
                      onPress={() => setPayMethod(pm)}
                    />
                  ))}
                </ScrollView>

                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <DatePickerField label={_t("Payment Date *")} value={payDate} onChange={setPayDate} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldInput
                      label={_t("Reference / UTR *")}
                      value={payRef}
                      onChangeText={setPayRef}
                      placeholder={_t("TXN-...")}
                    />
                  </View>
                </View>

                <FieldInput label={_t("Remarks")} value={payRemarks} onChangeText={setPayRemarks} />

                {finalizeDeal?.email ? (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 11, color: colors.textMuted, flex: 1 }}>{_t("Send official receipt email")}</Text>
                    <Switch value={sendReceiptEmail} onValueChange={setSendReceiptEmail} />
                  </View>
                ) : null}

                <Button
                  title="Record Payment"
                  loading={savingPayment}
                  icon={<Plus size={14} color={colors.primaryText} />}
                  onPress={handleAddPayment}
                />
              </Card>
            ) : null}
          </ScrollView>
        </Card>
      </KeyboardModal>
    </View>
  );
}
