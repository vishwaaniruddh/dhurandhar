import React, { useState, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  FlatList,
  RefreshControl,
  ScrollView,
  Alert,
  TouchableOpacity,
} from 'react-native';
import { Plus, X } from 'lucide-react-native';
import { apiFetch } from '../api/client';
import { useTheme } from '../context/ThemeContext';
import { useI18n } from '../i18n/I18nContext';
import { Card, Badge, Button, FieldInput, KeyboardModal } from './ui/Primitives';
import { DatePickerField, TimePickerField, DateTimePickerField } from './ui/DateTimePickerField';

export interface FormFieldDef {
  key: string;
  label: string;
  placeholder?: string;
  defaultValue?: string;
  keyboardType?: 'default' | 'numeric' | 'email-address' | 'phone-pad';
  type?: 'text' | 'date' | 'time' | 'datetime';
  required?: boolean;
}

interface ResourceListScreenProps {
  endpoint: string;
  createEndpoint?: string;
  createMethod?: 'POST' | 'PUT';
  titleKey: string;
  subtitleKey?: string;
  metaKey?: string;
  statusKey?: string;
  emptyText?: string;
  searchPlaceholder?: string;
  createTitle?: string;
  createFields?: FormFieldDef[];
  extraPayload?: Record<string, any>;
  onActionPress?: (item: any, reload: () => void) => void;
  actionLabel?: string;
}

export const ResourceListScreen: React.FC<ResourceListScreenProps> = ({
  endpoint,
  createEndpoint,
  createMethod = 'POST',
  titleKey,
  subtitleKey,
  metaKey,
  statusKey,
  emptyText = 'No records found.',
  searchPlaceholder = 'Search records...',
  createTitle,
  createFields,
  extraPayload,
  onActionPress,
  actionLabel,
}) => {
  const { colors } = useTheme();
  const { t } = useI18n();
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, string>>({});

  const loadItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch(endpoint);
      const list = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res)
        ? res
        : [];
      setItems(list);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [endpoint]);

  useEffect(() => {
    loadItems();
  }, [loadItems]);

  const openCreate = () => {
    const initial: Record<string, string> = {};
    (createFields || []).forEach((f) => {
      initial[f.key] = f.defaultValue || '';
    });
    setFormValues(initial);
    setModalOpen(true);
  };

  const handleSave = async () => {
    for (const f of createFields || []) {
      if (f.required && !String(formValues[f.key] || '').trim()) {
        Alert.alert(t('Validation'), `${t(f.label)} ${t('is required.')}`);
        return;
      }
    }
    setSaving(true);
    try {
      const res = await apiFetch(createEndpoint || endpoint, {
        method: createMethod,
        body: JSON.stringify({ ...formValues, ...(extraPayload || {}) }),
      });
      if (res.success) {
        Alert.alert(t('Success'), t(res.message || 'Saved successfully.'));
        setModalOpen(false);
        loadItems();
      } else {
        Alert.alert(t('Error'), t(res.error || 'Failed to save.'));
      }
    } catch (err: any) {
      Alert.alert(t('Error'), err?.message || t('Request failed.'));
    } finally {
      setSaving(false);
    }
  };

  const filtered = items.filter((item) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return JSON.stringify(item).toLowerCase().includes(q);
  });

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ padding: 16, paddingBottom: 8, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <FieldInput value={search} onChangeText={setSearch} placeholder={searchPlaceholder} />
        </View>
        {createFields && createFields.length > 0 ? (
          <TouchableOpacity
            onPress={openCreate}
            style={{
              height: 44,
              paddingHorizontal: 14,
              borderRadius: 10,
              backgroundColor: colors.primary,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Plus size={16} color={colors.primaryText} />
            <Text style={{ fontSize: 13, fontWeight: '700', color: colors.primaryText }}>{t('Add')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(item, idx) => String(item.id || idx)}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadItems} />}
        contentContainerStyle={{ padding: 16, gap: 10 }}
        ListEmptyComponent={
          <Card style={{ alignItems: 'center', paddingVertical: 28 }}>
            <Text style={{ fontSize: 13, color: colors.textMuted }}>
              {loading ? t('Loading...') : t(emptyText)}
            </Text>
          </Card>
        }
        renderItem={({ item }) => {
          const titleVal = item[titleKey] || item.name || item.title || `#${item.id || ''}`;
          const subVal = subtitleKey ? item[subtitleKey] : null;
          const metaVal = metaKey ? item[metaKey] : null;
          const statusVal = statusKey ? item[statusKey] : null;
          const statusLower = String(statusVal || '').toLowerCase();
          const tone =
            statusLower.includes('active') || statusLower.includes('approved') || statusLower.includes('paid') || statusLower.includes('completed') || statusLower.includes('resolved')
              ? 'success'
              : statusLower.includes('pending') || statusLower.includes('draft') || statusLower.includes('open')
              ? 'warning'
              : statusLower.includes('reject') || statusLower.includes('inactive') || statusLower.includes('suspend')
              ? 'danger'
              : 'neutral';

          return (
            <Card style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text, flex: 1 }} numberOfLines={2}>
                  {String(titleVal)}
                </Text>
                {statusVal ? <Badge label={String(statusVal)} tone={tone} /> : null}
              </View>
              {subVal ? (
                <Text style={{ fontSize: 12, color: colors.textMuted }} numberOfLines={2}>
                  {String(subVal)}
                </Text>
              ) : null}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 2 }}>
                {metaVal ? (
                  <Text style={{ fontSize: 11, color: colors.textSubtle }}>{String(metaVal)}</Text>
                ) : (
                  <View />
                )}
                {onActionPress && actionLabel ? (
                  <Button
                    title={actionLabel}
                    variant="outline"
                    style={{ height: 32, paddingHorizontal: 10 }}
                    onPress={() => onActionPress(item, loadItems)}
                  />
                ) : null}
              </View>
            </Card>
          );
        }}
      />

      {createFields && createFields.length > 0 ? (
        <KeyboardModal visible={modalOpen} backdropColor="rgba(0,0,0,0.45)" onRequestClose={() => setModalOpen(false)}>
          <Card style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0, maxHeight: '85%', paddingBottom: 24 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>
                {t(createTitle || 'Add Record')}
              </Text>
              <TouchableOpacity onPress={() => setModalOpen(false)}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 16 }}>
              {createFields.map((f) => {
                const lbl = `${f.label}${f.required ? ' *' : ''}`;
                if (f.type === 'date') {
                  return (
                    <DatePickerField
                      key={f.key}
                      label={lbl}
                      value={formValues[f.key] || ''}
                      onChange={(val) => setFormValues((prev) => ({ ...prev, [f.key]: val }))}
                    />
                  );
                }
                if (f.type === 'time') {
                  return (
                    <TimePickerField
                      key={f.key}
                      label={lbl}
                      value={formValues[f.key] || ''}
                      onChange={(val) => setFormValues((prev) => ({ ...prev, [f.key]: val }))}
                    />
                  );
                }
                if (f.type === 'datetime') {
                  return (
                    <DateTimePickerField
                      key={f.key}
                      label={lbl}
                      value={formValues[f.key] || ''}
                      onChange={(val) => setFormValues((prev) => ({ ...prev, [f.key]: val }))}
                    />
                  );
                }
                return (
                  <FieldInput
                    key={f.key}
                    label={lbl}
                    value={formValues[f.key] || ''}
                    onChangeText={(val) => setFormValues((prev) => ({ ...prev, [f.key]: val }))}
                    placeholder={f.placeholder}
                    keyboardType={f.keyboardType || 'default'}
                  />
                );
              })}
              <Button title={t("Save")} onPress={handleSave} loading={saving} style={{ marginTop: 6 }} />
            </ScrollView>
          </Card>
        </KeyboardModal>
      ) : null}
    </View>
  );
};
