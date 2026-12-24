import React, { useState, useEffect } from 'react';
import { View, Text, ScrollView, TouchableOpacity } from 'react-native';
import {
  X,
  Plus,
  Trash2,
  Truck,
  PackageCheck,
  Send,
  CheckCircle2,
  ClipboardList,
} from 'lucide-react-native';
import { apiFetch } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import {
  Card,
  Badge,
  Button,
  FieldInput,
  KeyboardModal,
  SegmentedControl,
} from '../ui/Primitives';
import { DatePickerField } from '../ui/DateTimePickerField';
import {
  formatMoneyExact,
  getInventoryStatusTone,
  getLocalDateString,
} from '../../constants/inventory';
import { confirmAction, notify } from '../../utils/feedback';
import { useI18n } from '../../i18n/I18nContext';

export interface OrderLineDraft {
  product_id: string;
  quantity: string;
  price: string; // unit_cost for PO, unit_price for SO
}

function LineItemsEditor({
  lines,
  products,
  priceLabel,
  currency,
  onChange,
}: {
  lines: OrderLineDraft[];
  products: any[];
  priceLabel: string;
  currency: string;
  onChange: (next: OrderLineDraft[]) => void;
}) {
  const { t: _t } = useI18n();
  const { colors } = useTheme();

  const updateLine = (idx: number, patch: Partial<OrderLineDraft>) => {
    onChange(lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  };

  const addLine = () => {
    const first = products[0];
    const defaultPrice =
      priceLabel === 'Unit Cost' ? String(first?.cost_price ?? 0) : String(first?.sale_price ?? 0);
    onChange([
      ...lines,
      { product_id: first ? String(first.id) : '', quantity: '1', price: defaultPrice },
    ]);
  };

  const removeLine = (idx: number) => {
    if (lines.length <= 1) return;
    onChange(lines.filter((_, i) => i !== idx));
  };

  const total = lines.reduce((sum, l) => sum + (parseInt(l.quantity, 10) || 0) * (parseFloat(l.price) || 0), 0);

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textMuted }}>{_t("Order Line Items")}</Text>
        <Button
          title={_t("Add Line")}
          variant="outline"
          style={{ height: 30, paddingHorizontal: 10 }}
          icon={<Plus size={13} color={colors.accent} />}
          onPress={addLine}
        />
      </View>

      {lines.map((line, idx) => (
        <Card key={idx} style={{ padding: 12, backgroundColor: colors.cardMuted, gap: 8 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{_t("Item #")}{idx + 1}</Text>
            {lines.length > 1 ? (
              <TouchableOpacity onPress={() => removeLine(idx)}>
                <Trash2 size={15} color={colors.danger} />
              </TouchableOpacity>
            ) : null}
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {products.map((p) => {
              const selected = line.product_id === String(p.id);
              return (
                <Button
                  key={p.id}
                  title={`${p.sku} (${p.total_stock ?? 0})`}
                  variant={selected ? 'primary' : 'outline'}
                  style={{ height: 30, paddingHorizontal: 10 }}
                  onPress={() => {
                    const nextPrice =
                      priceLabel === 'Unit Cost' ? String(p.cost_price ?? 0) : String(p.sale_price ?? 0);
                    updateLine(idx, { product_id: String(p.id), price: nextPrice });
                  }}
                />
              );
            })}
          </ScrollView>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <FieldInput
                label={_t("Quantity")}
                value={line.quantity}
                onChangeText={(v) => updateLine(idx, { quantity: v })}
                keyboardType="numeric"
              />
            </View>
            <View style={{ flex: 1 }}>
              <FieldInput
                label={priceLabel}
                value={line.price}
                onChangeText={(v) => updateLine(idx, { price: v })}
                keyboardType="decimal-pad"
              />
            </View>
          </View>
        </Card>
      ))}

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 }}>
        <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textMuted }}>{_t("Estimated Order Total")}</Text>
        <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text, fontVariant: ['tabular-nums'] }}>
          {formatMoneyExact(total, currency)}
        </Text>
      </View>
    </View>
  );
}

function CourierSummaryBanner({ courier }: { courier: any }) {
  const { colors } = useTheme();
  if (!courier) return null;
  return (
    <Card style={{ backgroundColor: colors.infoBg, borderColor: colors.infoBorder, padding: 12, gap: 4 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Truck size={15} color={colors.info} />
          <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{courier.courier_name}</Text>
        </View>
        <Badge label={courier.status} tone={getInventoryStatusTone(courier.status)} />
      </View>
      <Text style={{ fontSize: 12, fontWeight: '700', color: colors.info }}>{courier.tracking_number}</Text>
      <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
        {courier.origin || 'Origin'} → {courier.destination || 'Destination'}
      </Text>
    </Card>
  );
}

/* ───────────────────── PURCHASE ORDER MODALS ───────────────────── */

export function PurchaseOrderFormModal({
  visible,
  suppliers,
  products,
  currency,
  onClose,
  onSaved,
}: {
  visible: boolean;
  suppliers: any[];
  products: any[];
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const [supplierId, setSupplierId] = useState('');
  const [orderDate, setOrderDate] = useState(getLocalDateString());
  const [status, setStatus] = useState<'Draft' | 'Sent'>('Draft');
  const [lines, setLines] = useState<OrderLineDraft[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setSupplierId(suppliers[0] ? String(suppliers[0].id) : '');
    setOrderDate(getLocalDateString());
    setStatus('Draft');
    setLines(
      products[0]
        ? [{ product_id: String(products[0].id), quantity: '10', price: String(products[0].cost_price ?? 0) }]
        : []
    );
  }, [visible, suppliers, products]);

  const handleSubmit = async () => {
    if (!supplierId) {
      notify(_t("Validation"), _t("Please create/select a Supplier first."));
      return;
    }
    const items = lines
      .filter((l) => Number(l.product_id) > 0 && (parseInt(l.quantity, 10) || 0) > 0)
      .map((l) => ({
        product_id: Number(l.product_id),
        quantity: parseInt(l.quantity, 10) || 1,
        unit_cost: parseFloat(l.price) || 0,
      }));
    if (items.length === 0) {
      notify(_t("Validation"), _t("Add at least one line item with quantity > 0."));
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch('/inventory/orders', {
        method: 'POST',
        body: JSON.stringify({
          supplier_id: Number(supplierId),
          order_date: orderDate.trim() || getLocalDateString(),
          status,
          items,
        }),
      });
      if (res.success) {
        notify(
          _t("Purchase Order Created"),
          status === 'Sent'
            ? `${res.message || 'PO sent.'} DHL Express shipment auto-dispatched.`
            : res.message || 'Saved as Draft.'
        );
        onSaved();
        onClose();
      } else {
        notify(_t("Error"), res.error || 'Failed to create PO.');
      }
    } catch (err: any) {
      notify(_t("Error"), err?.message || 'Network error.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
      <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '92%', paddingBottom: 24, gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("New Purchase Order")}</Text>
          <TouchableOpacity onPress={onClose}>
            <X size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.textMuted }}>{_t("Select Supplier *")}</Text>
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {suppliers.map((s) => (
                <Button
                  key={s.id}
                  title={s.name}
                  variant={supplierId === String(s.id) ? 'primary' : 'outline'}
                  style={{ height: 32, paddingHorizontal: 12 }}
                  onPress={() => setSupplierId(String(s.id))}
                />
              ))}
            </ScrollView>
          </View>

          <DatePickerField label={_t("Order Date")} value={orderDate} onChange={setOrderDate} />

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.textMuted }}>{_t("Initial Status")}</Text>
            <SegmentedControl
              value={status}
              onChange={setStatus}
              options={[
                { key: 'Draft', label: 'Draft' },
                { key: 'Sent', label: 'Send & Dispatch Courier' },
              ]}
            />
          </View>

          <LineItemsEditor
            lines={lines}
            products={products}
            priceLabel="Unit Cost"
            currency={currency}
            onChange={setLines}
          />

          <Button title={_t("Create Purchase Order")} loading={saving} onPress={handleSubmit} />
        </ScrollView>
      </Card>
    </KeyboardModal>
  );
}

export function PurchaseOrderReceiveModal({
  visible,
  order,
  warehouses,
  onClose,
  onReceived,
}: {
  visible: boolean;
  order: any | null;
  warehouses: any[];
  onClose: () => void;
  onReceived: () => void;
}) {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const activeHubs = warehouses.filter((w) => w.status === 'Active');
  const [warehouseId, setWarehouseId] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setWarehouseId(activeHubs[0] ? String(activeHubs[0].id) : '');
    }
  }, [visible]);

  if (!order) return null;

  const handleReceive = async () => {
    if (!warehouseId) {
      notify(_t("Validation"), _t("Create/activate a warehouse first to receive stock."));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/inventory/orders', {
        method: 'PUT',
        body: JSON.stringify({
          id: order.id,
          status: 'Received',
          warehouse_id: Number(warehouseId),
        }),
      });
      if (res.success) {
        notify(_t("Received"), res.message || 'Stock added to warehouse and courier marked Delivered.');
        onReceived();
        onClose();
      } else {
        notify(_t("Error"), res.error || 'Receive failed.');
      }
    } catch (err: any) {
      notify(_t("Error"), err?.message || 'Network error.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardModal visible={visible} align="center" onRequestClose={onClose}>
      <Card style={{ maxHeight: '85%', gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <PackageCheck size={18} color={colors.success} />
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Receive #PO-00")}{order.id}</Text>
          </View>
          <TouchableOpacity onPress={onClose}>
            <X size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
          <Text style={{ fontSize: 12.5, color: colors.textMuted }}>
            {_t("Select destination warehouse to intake consignment items and mark linked shipment Delivered.")}
          </Text>
          {activeHubs.length === 0 ? (
            <Text style={{ fontSize: 12, color: colors.danger }}>{_t("No Active warehouses available.")}</Text>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {activeHubs.map((w) => (
                <Button
                  key={w.id}
                  title={w.name}
                  variant={warehouseId === String(w.id) ? 'primary' : 'outline'}
                  style={{ height: 34, paddingHorizontal: 12 }}
                  onPress={() => setWarehouseId(String(w.id))}
                />
              ))}
            </ScrollView>
          )}
          <Button title={_t("Confirm Stock Intake")} loading={saving} disabled={activeHubs.length === 0} onPress={handleReceive} />
        </ScrollView>
      </Card>
    </KeyboardModal>
  );
}

export function PurchaseOrderDetailModal({
  visible,
  order,
  currency,
  onClose,
  onDispatch,
  onOpenReceive,
  onStatusUpdated,
}: {
  visible: boolean;
  order: any | null;
  currency: string;
  onClose: () => void;
  onDispatch: (po: any) => Promise<void>;
  onOpenReceive: (po: any) => void;
  onStatusUpdated: () => void;
}) {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !order?.id) {
      setDetail(null);
      return;
    }
    setLoading(true);
    apiFetch(`/inventory/orders?id=${order.id}`)
      .then((res) => {
        if (res.success && res.data) setDetail(res.data);
        else setDetail(order);
      })
      .catch(() => setDetail(order))
      .finally(() => setLoading(false));
  }, [visible, order]);

  const active = detail || order;
  if (!active) return null;
  const items: any[] = Array.isArray(active.items) ? active.items : [];

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
      <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <ClipboardList size={17} color={colors.accent} />
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>#PO-00{active.id}</Text>
              <Badge label={active.status} tone={getInventoryStatusTone(active.status)} />
            </View>
            <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
              {active.supplier_name} • {active.order_date}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose}>
            <X size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
          {(active.supplier_email || active.supplier_phone) ? (
            <Card style={{ backgroundColor: colors.cardMuted, padding: 12, gap: 2 }}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{_t("Supplier Contact")}</Text>
              {active.supplier_email ? <Text style={{ fontSize: 12, color: colors.textMuted }}>{active.supplier_email}</Text> : null}
              {active.supplier_phone ? <Text style={{ fontSize: 12, color: colors.textMuted }}>{active.supplier_phone}</Text> : null}
            </Card>
          ) : null}

          <CourierSummaryBanner courier={active.courier} />

          <Card style={{ backgroundColor: colors.cardMuted, gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{_t("Items (")}{items.length})</Text>
            {loading ? (
              <Text style={{ fontSize: 12, color: colors.textMuted }}>{_t("Loading items...")}</Text>
            ) : (
              items.map((it, idx) => (
                <View
                  key={idx}
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingVertical: 6,
                    borderBottomWidth: idx < items.length - 1 ? 1 : 0,
                    borderBottomColor: colors.border,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{it.product_name}</Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {it.product_sku} • {it.quantity} × {formatMoneyExact(it.unit_cost, currency)}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                    {formatMoneyExact(Number(it.quantity) * Number(it.unit_cost), currency)}
                  </Text>
                </View>
              ))
            )}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textMuted }}>{_t("Total Amount")}</Text>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {formatMoneyExact(active.total_amount, currency)}
              </Text>
            </View>
          </Card>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {active.status === 'Draft' ? (
              <Button
                title={_t("Dispatch → Sent")}
                style={{ flex: 1 }}
                icon={<Send size={14} color={colors.primaryText} />}
                onPress={async () => {
                  await onDispatch(active);
                  onStatusUpdated();
                  onClose();
                }}
              />
            ) : null}
            {active.status === 'Sent' || active.status === 'Draft' ? (
              <Button
                title={_t("Receive Stock")}
                variant={active.status === 'Sent' ? 'primary' : 'outline'}
                style={{ flex: 1 }}
                icon={<PackageCheck size={14} color={active.status === 'Sent' ? colors.primaryText : colors.text} />}
                onPress={() => {
                  onClose();
                  onOpenReceive(active);
                }}
              />
            ) : null}
          </View>
        </ScrollView>
      </Card>
    </KeyboardModal>
  );
}

/* ───────────────────── SALES ORDER MODALS ───────────────────── */

export function SalesOrderFormModal({
  visible,
  products,
  currency,
  onClose,
  onSaved,
}: {
  visible: boolean;
  products: any[];
  currency: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const [customerName, setCustomerName] = useState('');
  const [orderDate, setOrderDate] = useState(getLocalDateString());
  const [status, setStatus] = useState<'Draft' | 'Approved'>('Draft');
  const [lines, setLines] = useState<OrderLineDraft[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setCustomerName('');
    setOrderDate(getLocalDateString());
    setStatus('Draft');
    setLines(
      products[0]
        ? [{ product_id: String(products[0].id), quantity: '1', price: String(products[0].sale_price ?? 0) }]
        : []
    );
  }, [visible, products]);

  const handleSubmit = async () => {
    if (!customerName.trim()) {
      notify(_t("Validation"), _t("Customer name is required."));
      return;
    }
    const items = lines
      .filter((l) => Number(l.product_id) > 0 && (parseInt(l.quantity, 10) || 0) > 0)
      .map((l) => ({
        product_id: Number(l.product_id),
        quantity: parseInt(l.quantity, 10) || 1,
        unit_price: parseFloat(l.price) || 0,
      }));
    if (items.length === 0) {
      notify(_t("Validation"), _t("Add at least one item."));
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch('/inventory/sales-orders', {
        method: 'POST',
        body: JSON.stringify({
          customer_name: customerName.trim(),
          order_date: orderDate.trim() || getLocalDateString(),
          status,
          items,
        }),
      });
      if (res.success) {
        notify(_t("Created"), res.message || 'Sales order created.');
        onSaved();
        onClose();
      } else {
        notify(_t("Error"), res.error || 'Failed to create SO.');
      }
    } catch (err: any) {
      notify(_t("Error"), err?.message || 'Network error.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
      <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '92%', paddingBottom: 24, gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("New Sales Order")}</Text>
          <TouchableOpacity onPress={onClose}>
            <X size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
          <FieldInput
            label={_t("Customer / Client Name *")}
            value={customerName}
            onChangeText={setCustomerName}
            placeholder={_t("e.g. Acme Corp Retail")}
          />
          <DatePickerField label={_t("Order Date")} value={orderDate} onChange={setOrderDate} />

          <View style={{ gap: 6 }}>
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: colors.textMuted }}>{_t("Initial Status")}</Text>
            <SegmentedControl
              value={status}
              onChange={setStatus}
              options={[
                { key: 'Draft', label: 'Draft' },
                { key: 'Approved', label: 'Approved (Ready to Ship)' },
              ]}
            />
          </View>

          <LineItemsEditor
            lines={lines}
            products={products}
            priceLabel="Unit Price"
            currency={currency}
            onChange={setLines}
          />

          <Button title={_t("Create Sales Order")} loading={saving} onPress={handleSubmit} />
        </ScrollView>
      </Card>
    </KeyboardModal>
  );
}

export function SalesOrderDispatchModal({
  visible,
  order,
  warehouses,
  onClose,
  onShipped,
}: {
  visible: boolean;
  order: any | null;
  warehouses: any[];
  onClose: () => void;
  onShipped: () => void;
}) {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const activeHubs = warehouses.filter((w) => w.status === 'Active');
  const [warehouseId, setWarehouseId] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setWarehouseId(activeHubs[0] ? String(activeHubs[0].id) : '');
    }
  }, [visible]);

  if (!order) return null;

  const handleDispatch = async () => {
    if (!warehouseId) {
      notify(_t("Validation"), _t("Select a source warehouse."));
      return;
    }
    setSaving(true);
    try {
      const res = await apiFetch('/inventory/sales-orders', {
        method: 'PUT',
        body: JSON.stringify({
          id: order.id,
          status: 'Shipped',
          warehouse_id: Number(warehouseId),
        }),
      });
      if (res.success) {
        notify(_t("Shipped"), res.message || 'Stock deducted and FedEx courier created.');
        onShipped();
        onClose();
      } else {
        notify(_t("Dispatch Blocked"), res.error || 'Insufficient stock or dispatch error.');
      }
    } catch (err: any) {
      notify(_t("Error"), err?.message || 'Network error.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardModal visible={visible} align="center" onRequestClose={onClose}>
      <Card style={{ maxHeight: '85%', gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Truck size={18} color={colors.accent} />
            <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>{_t("Ship #SO-00")}{order.id}</Text>
          </View>
          <TouchableOpacity onPress={onClose}>
            <X size={18} color={colors.textMuted} />
          </TouchableOpacity>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
          <Text style={{ fontSize: 12.5, color: colors.textMuted }}>
            {_t("Select source warehouse to deduct stock OUT for")} {order.customer_name} {_t("and generate FedEx Logistics tracking.")}
          </Text>
          <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {activeHubs.map((w) => (
              <Button
                key={w.id}
                title={w.name}
                variant={warehouseId === String(w.id) ? 'primary' : 'outline'}
                style={{ height: 34, paddingHorizontal: 12 }}
                onPress={() => setWarehouseId(String(w.id))}
              />
            ))}
          </ScrollView>
          <Button title={_t("Commit Stock Out & Ship")} loading={saving} disabled={activeHubs.length === 0} onPress={handleDispatch} />
        </ScrollView>
      </Card>
    </KeyboardModal>
  );
}

export function SalesOrderDetailModal({
  visible,
  order,
  currency,
  onClose,
  onApprove,
  onOpenDispatch,
  onDelete,
}: {
  visible: boolean;
  order: any | null;
  currency: string;
  onClose: () => void;
  onApprove: (so: any) => Promise<void>;
  onOpenDispatch: (so: any) => void;
  onDelete: (so: any) => Promise<void>;
}) {
  const { t: _t } = useI18n();
  const { colors } = useTheme();
  const [detail, setDetail] = useState<any>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!visible || !order?.id) {
      setDetail(null);
      return;
    }
    setLoading(true);
    apiFetch(`/inventory/sales-orders?id=${order.id}`)
      .then((res) => {
        if (res.success && res.data) setDetail(res.data);
        else setDetail(order);
      })
      .catch(() => setDetail(order))
      .finally(() => setLoading(false));
  }, [visible, order]);

  const active = detail || order;
  if (!active) return null;
  const items: any[] = Array.isArray(active.items) ? active.items : [];

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
      <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '90%', paddingBottom: 24, gap: 12 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>#SO-00{active.id}</Text>
              <Badge label={active.status} tone={getInventoryStatusTone(active.status)} />
            </View>
            <Text style={{ fontSize: 12, color: colors.textMuted, marginTop: 2 }}>
              {active.customer_name} • {active.order_date}
            </Text>
          </View>
          <TouchableOpacity onPress={onClose}>
            <X size={20} color={colors.textMuted} />
          </TouchableOpacity>
        </View>

        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
          <CourierSummaryBanner courier={active.courier} />

          <Card style={{ backgroundColor: colors.cardMuted, gap: 8 }}>
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{_t("Items (")}{items.length})</Text>
            {loading ? (
              <Text style={{ fontSize: 12, color: colors.textMuted }}>{_t("Loading items...")}</Text>
            ) : (
              items.map((it, idx) => (
                <View
                  key={idx}
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingVertical: 6,
                    borderBottomWidth: idx < items.length - 1 ? 1 : 0,
                    borderBottomColor: colors.border,
                  }}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.text }}>{it.product_name}</Text>
                    <Text style={{ fontSize: 11, color: colors.textMuted }}>
                      {it.product_sku} • {it.quantity} × {formatMoneyExact(it.unit_price, currency)}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 13, fontWeight: '800', color: colors.text }}>
                    {formatMoneyExact(Number(it.quantity) * Number(it.unit_price), currency)}
                  </Text>
                </View>
              ))
            )}
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingTop: 6, borderTopWidth: 1, borderTopColor: colors.border }}>
              <Text style={{ fontSize: 13, fontWeight: '700', color: colors.textMuted }}>{_t("Total Value")}</Text>
              <Text style={{ fontSize: 16, fontWeight: '800', color: colors.text }}>
                {formatMoneyExact(active.total_amount, currency)}
              </Text>
            </View>
          </Card>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {active.status === 'Draft' ? (
              <Button
                title={_t("Approve")}
                style={{ flex: 1 }}
                icon={<CheckCircle2 size={14} color={colors.primaryText} />}
                onPress={async () => {
                  await onApprove(active);
                  onClose();
                }}
              />
            ) : null}
            {active.status === 'Approved' ? (
              <Button
                title={_t("Ship Stock OUT")}
                style={{ flex: 1 }}
                icon={<Truck size={14} color={colors.primaryText} />}
                onPress={() => {
                  onClose();
                  onOpenDispatch(active);
                }}
              />
            ) : null}
            {active.status !== 'Shipped' ? (
              <Button
                title={_t("Delete")}
                variant="danger"
                style={{ flex: 1 }}
                icon={<Trash2 size={14} color="#ffffff" />}
                onPress={async () => {
                  const ok = await confirmAction(_t("Delete Sales Order"), `Delete #SO-00${active.id}?`, 'Delete', true);
                  if (!ok) return;
                  await onDelete(active);
                  onClose();
                }}
              />
            ) : null}
          </View>
        </ScrollView>
      </Card>
    </KeyboardModal>
  );
}
