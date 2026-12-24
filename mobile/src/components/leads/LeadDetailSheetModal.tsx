import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Switch,
  Linking,
  Platform,
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import {
  X,
  Phone,
  Mail,
  MessageSquare,
  Edit3,
  ArrowRightLeft,
  Upload,
  Trash2,
  ExternalLink,
  Sparkles,
  FileText,
  RotateCcw,
  Flame,
  Calendar,
  StickyNote,
  MapPin,
} from 'lucide-react-native';
import * as Location from 'expo-location';
import { apiFetch, getDefaultApiBaseUrl } from '../../api/client';
import { useTheme } from '../../context/ThemeContext';
import { useAuth } from '../../context/AuthContext';
import { getStorageItem } from '../../utils/storage';
import {
  Card,
  Badge,
  Button,
  FieldInput,
  KeyboardModal,
  SegmentedControl,
  SearchBar,
} from '../ui/Primitives';
import {
  STAGE_WIN_PROBABILITY,
  normalizeStage,
  getStageTone,
  getAllowedNextStages,
  getLeadPhone,
  getLeadValue,
  getScoreTier,
  parseTagsList,
  formatMoney,
} from '../../constants/leads';
import { confirmAction, notify } from '../../utils/feedback';
import { useI18n } from '../../i18n/I18nContext';

const TIMELINE_FILTERS = ['All', 'Note', 'Call', 'Visit', 'Email', 'Meeting', 'Status', 'Proposal'];
const DOC_TYPES = ['General', 'Proposal', 'Contract', 'Invoice', 'KYC / Scope'];

interface Props {
  visible: boolean;
  lead: any | null;
  onClose: () => void;
  onEdit: (lead: any) => void;
  onOpenStageTransition: (lead: any, nextStage: string) => void;
  onOpenAi: (lead: any) => void;
  onOpenProposal: (lead: any) => void;
  onOpenConvert: (lead: any) => void;
  onRecycleLead?: (lead: any) => void;
  onRefreshLeadList: () => void;
}

export const LeadDetailSheetModal: React.FC<Props> = ({
  visible,
  lead,
  onClose,
  onEdit,
  onOpenStageTransition,
  onOpenAi,
  onOpenProposal,
  onOpenConvert,
  onRecycleLead,
  onRefreshLeadList,
}) => {
  const { t: _t } = useI18n();
  const { user } = useAuth();
  const { colors } = useTheme();
  const currency = user?.currency_symbol || '₹';

  const [tab, setTab] = useState<'timeline' | 'attachments'>('timeline');
  const [timeline, setTimeline] = useState<any[]>([]);
  const [loadingTimeline, setLoadingTimeline] = useState(false);
  const [timelineFilter, setTimelineFilter] = useState('All');
  const [timelineSearch, setTimelineSearch] = useState('');

  // Quick activity composer
  const [actType, setActType] = useState<'Note' | 'Call' | 'Visit' | 'Meeting' | 'Email'>('Note');
  const [callOutcome, setCallOutcome] = useState('Answered');
  const [visitOutcome, setVisitOutcome] = useState('Interested');
  const [details, setDetails] = useState('');
  const [sendEmailClient, setSendEmailClient] = useState(false);
  const [postingAct, setPostingAct] = useState(false);

  // Attachments
  const [attachments, setAttachments] = useState<any[]>([]);
  const [loadingAtt, setLoadingAtt] = useState(false);
  const [docType, setDocType] = useState('General');
  const [attDesc, setAttDesc] = useState('');
  const [uploadingAtt, setUploadingAtt] = useState(false);

  const loadTimeline = useCallback(async (leadId: number) => {
    setLoadingTimeline(true);
    try {
      const res = await apiFetch(`/lead-activities?lead_id=${leadId}&timeline=1`);
      if (res.success && Array.isArray(res.data)) {
        setTimeline(res.data);
      } else {
        const fb = await apiFetch(`/activities?lead_id=${leadId}`);
        if (fb.success && Array.isArray(fb.data)) setTimeline(fb.data);
      }
    } catch {
      // ignore
    } finally {
      setLoadingTimeline(false);
    }
  }, []);

  const loadAttachments = useCallback(async (leadId: number) => {
    setLoadingAtt(true);
    try {
      const res = await apiFetch(`/lead-attachments?lead_id=${leadId}`);
      if (res.success && Array.isArray(res.data)) setAttachments(res.data);
    } catch {
      // ignore
    } finally {
      setLoadingAtt(false);
    }
  }, []);

  useEffect(() => {
    if (!visible || !lead?.id) return;
    setTab('timeline');
    setDetails('');
    setSendEmailClient(false);
    loadTimeline(lead.id);
    loadAttachments(lead.id);
  }, [visible, lead?.id, loadTimeline, loadAttachments]);

  const handleLogActivity = async () => {
    if (!lead?.id || !details.trim()) {
      notify(_t("Validation"), _t("Please enter activity notes or details."));
      return;
    }
    setPostingAct(true);
    try {
      const finalDetails =
        actType === 'Call' ? `[Outcome: ${callOutcome}] ${details.trim()}` : details.trim();
      let res: any;
      if (actType === 'Visit') {
        let lat: number | null = null;
        let lng: number | null = null;
        let addr: string | null = null;
        try {
          const perm = await Location.getForegroundPermissionsAsync();
          if (perm.status === 'granted') {
            const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
            lat = Number(pos.coords.latitude.toFixed(7));
            lng = Number(pos.coords.longitude.toFixed(7));
            addr = `GPS ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
          }
        } catch {
          // GPS optional inside inline sheet
        }
        res = await apiFetch('/crm-visits', {
          method: 'POST',
          body: JSON.stringify({
            action: 'log_visit',
            lead_id: lead.id,
            visit_type: 'Site Visit',
            visit_status: 'Completed',
            outcome: visitOutcome,
            summary: finalDetails,
            checkin_lat: lat,
            checkin_lng: lng,
            checkin_address: addr,
          }),
        });
      } else {
        res = await apiFetch('/lead-activities', {
          method: 'POST',
          body: JSON.stringify({
            lead_id: lead.id,
            activity_type: actType,
            details: finalDetails,
          }),
        });
      }
      if (res.success) {
        if (sendEmailClient && lead.email) {
          await apiFetch('/send-lead-email', {
            method: 'POST',
            body: JSON.stringify({
              action: 'send_to_lead',
              lead_id: lead.id,
              template_key: 'lead_activity_update',
              activity_type: actType,
              details: finalDetails,
              currency_symbol: currency,
            }),
          }).catch(() => {});
        }
        setDetails('');
        await loadTimeline(lead.id);
        onRefreshLeadList();
      } else {
        notify(_t("Error"), res.error || 'Could not log activity.');
      }
    } catch {
      notify(_t("Error"), _t("Network error."));
    } finally {
      setPostingAct(false);
    }
  };

  const handleUploadAttachment = async () => {
    if (!lead?.id) return;
    try {
      const pick = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (pick.canceled || !pick.assets?.[0]) return;
      const asset = pick.assets[0];
      setUploadingAtt(true);

      const fd = new FormData();
      fd.append('lead_id', String(lead.id));
      fd.append('document_type', docType);
      if (attDesc.trim()) fd.append('description', attDesc.trim());

      const fileName = asset.name || `doc_${Date.now()}`;
      if (Platform.OS === 'web' && (asset as any).file) {
        fd.append('file', (asset as any).file);
      } else if (Platform.OS === 'web') {
        const blob = await fetch(asset.uri).then((r) => r.blob());
        fd.append('file', blob, fileName);
      } else {
        fd.append('file', {
          uri: asset.uri,
          name: fileName,
          type: asset.mimeType || 'application/octet-stream',
        } as any);
      }

      const res = await apiFetch('/lead-attachments', {
        method: 'POST',
        body: fd,
        skipJsonContentType: true,
      });
      if (res.success) {
        notify(_t("Uploaded"), _t("Attachment uploaded successfully."));
        setAttDesc('');
        loadAttachments(lead.id);
      } else {
        notify(_t("Upload Failed"), res.error || 'Could not upload file.');
      }
    } catch {
      notify(_t("Error"), _t("Upload failed."));
    } finally {
      setUploadingAtt(false);
    }
  };

  const handleOpenAttachment = async (att: any) => {
    const token = await getStorageItem('crm_token');
    const url = `${getDefaultApiBaseUrl()}/lead-attachments?action=download&id=${att.id}&token=${encodeURIComponent(token || '')}`;
    Linking.openURL(url).catch(() => notify(_t("Download"), _t("Unable to open attachment URL.")));
  };

  const handleDeleteAttachment = async (att: any) => {
    const ok = await confirmAction(_t("Delete File"), `Delete "${att.file_name}"?`, 'Delete', true);
    if (!ok) return;
    try {
      const res = await apiFetch(`/lead-attachments?id=${att.id}`, { method: 'DELETE' });
      if (res.success && lead?.id) {
        loadAttachments(lead.id);
      } else {
        notify(_t("Error"), res.error || 'Delete failed.');
      }
    } catch {
      notify(_t("Error"), _t("Network error."));
    }
  };

  const filteredTimeline = useMemo(() => {
    const q = timelineSearch.toLowerCase();
    return timeline.filter((item) => {
      const typeStr = String(item.activity_type || item.type || '').toLowerCase();
      if (timelineFilter !== 'All' && !typeStr.includes(timelineFilter.toLowerCase())) return false;
      if (q) {
        const blob = `${item.details || ''} ${item.activity_type || ''} ${item.agent_name || ''}`.toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  }, [timeline, timelineFilter, timelineSearch]);

  if (!lead) return null;

  const phone = getLeadPhone(lead);
  const val = getLeadValue(lead);
  const stage = normalizeStage(lead.status);
  const allowedNext = getAllowedNextStages(stage);
  const primaryNextStage = allowedNext.find((s) => s !== 'Lost') || allowedNext[0];
  const scoreTier = getScoreTier(lead.lead_score ?? lead.score);
  const tags = parseTagsList(lead.tags);
  const winPct = stage === 'Closed' ? 100 : stage === 'Lost' ? 0 : STAGE_WIN_PROBABILITY[stage] ?? 10;
  const weightedVal = Math.round((val * winPct) / 100);
  const scoreNum = Number(lead.lead_score ?? lead.score ?? 0);

  const renderTimelineIcon = (rawType?: string) => {
    const t = String(rawType || '').toLowerCase();
    if (t.includes('visit')) return { Icon: MapPin, accent: colors.accent, tintBg: colors.accentBg, tintFg: colors.accent };
    if (t.includes('call')) return { Icon: Phone, accent: undefined, tintBg: colors.cardMuted, tintFg: colors.text };
    if (t.includes('proposal') || t.includes('quote') || t.includes('doc')) {
      return { Icon: FileText, accent: colors.accent, tintBg: colors.accentBg, tintFg: colors.accent };
    }
    if (t.includes('mail')) return { Icon: Mail, accent: colors.accent, tintBg: colors.accentBg, tintFg: colors.accent };
    if (t.includes('meet')) return { Icon: Calendar, accent: colors.info, tintBg: colors.infoBg, tintFg: colors.info };
    if (t.includes('status') || t.includes('stage')) {
      return { Icon: ArrowRightLeft, accent: colors.accent, tintBg: colors.accentBg, tintFg: colors.accent };
    }
    return { Icon: StickyNote, accent: undefined, tintBg: colors.cardMuted, tintFg: colors.textMuted };
  };

  return (
    <KeyboardModal visible={visible} onRequestClose={onClose}>
      <Card
        style={{
          width: '100%',
          backgroundColor: colors.card,
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          borderBottomLeftRadius: 0,
          borderBottomRightRadius: 0,
          maxHeight: '94%',
          paddingTop: 10,
          paddingHorizontal: 16,
          paddingBottom: 20,
          flexShrink: 1,
        }}
      >
        {/* Stitch 08 Centered Drag Handle */}
        <View style={{ alignItems: 'center', marginBottom: 10 }}>
          <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border }} />
        </View>

        <ScrollView
          keyboardShouldPersistTaps="handled"
          style={{ flexShrink: 1 }}
          contentContainerStyle={{ gap: 14, paddingBottom: 16 }}
          showsVerticalScrollIndicator={false}
        >
          {/* Stitch 08 Header Block */}
          <View style={{ gap: 6 }}>
            {/* Row 1: Stage Pill + Score Pill + Right Close X */}
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', flex: 1 }}>
                <Badge label={stage} tone={getStageTone(stage)} />
                <View
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 4,
                    paddingHorizontal: 9,
                    paddingVertical: 3.5,
                    borderRadius: 999,
                    backgroundColor:
                      scoreTier.label === 'Hot'
                        ? colors.successBg
                        : scoreTier.label === 'Warm'
                        ? colors.warningBg
                        : colors.infoBg,
                    borderWidth: 1,
                    borderColor:
                      scoreTier.label === 'Hot'
                        ? colors.successBorder
                        : scoreTier.label === 'Warm'
                        ? colors.warningBorder
                        : colors.infoBorder,
                  }}
                >
                  <Flame
                    size={11}
                    color={
                      scoreTier.label === 'Hot'
                        ? colors.success
                        : scoreTier.label === 'Warm'
                        ? colors.warning
                        : colors.info
                    }
                  />
                  <Text
                    style={{
                      fontSize: 10.5,
                      fontWeight: '700',
                      color:
                        scoreTier.label === 'Hot'
                          ? colors.success
                          : scoreTier.label === 'Warm'
                          ? colors.warning
                          : colors.info,
                    }}
                  >
                    {`${_t(scoreTier.label)} ${scoreNum}`}
                  </Text>
                </View>
                {lead.is_converted ? <Badge label="Converted" tone="success" /> : null}
              </View>

              <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} style={{ padding: 4 }}>
                <X size={20} color={colors.textMuted} />
              </TouchableOpacity>
            </View>

            {/* Row 2: Company / Lead Headline */}
            <Text style={{ fontSize: 19, fontWeight: '800', color: colors.text, letterSpacing: -0.3 }}>
              {lead.company_name || lead.name}
            </Text>

            {/* Row 3: Bold Headline Value */}
            <Text style={{ fontSize: 25, fontWeight: '800', color: colors.text, letterSpacing: -0.6 }}>
              {formatMoney(val, currency)}
            </Text>

            {/* Row 4: Weighted • Terms • Territory • Rep */}
            <Text style={{ fontSize: 12.5, color: colors.textMuted, lineHeight: 18 }}>
              {`${_t('Weighted:')} ${formatMoney(weightedVal, currency)}`}
              {lead.credit_terms ? ` • ${lead.credit_terms}` : ''}
              {lead.territory ? ` • ${_t('Territory:')} ${lead.territory}` : ''}
              {lead.agent ? ` • ${lead.agent}` : ''}
            </Text>

            {tags.length > 0 ? (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
                {tags.map((tg, idx) => (
                  <View
                    key={`${tg}-${idx}`}
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 3,
                      borderRadius: 999,
                      backgroundColor: colors.cardMuted,
                      borderWidth: 1,
                      borderColor: colors.borderSubtle,
                    }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: '600', color: colors.textMuted }}>{tg}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </View>

          {/* Stitch 08 Hairline-Bounded 5-Icon Quick Action Row */}
          <View
            style={{
              borderTopWidth: 1,
              borderBottomWidth: 1,
              borderColor: colors.borderSubtle,
              paddingVertical: 14,
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 6,
            }}
          >
            {(
              [
                {
                  key: 'call',
                  label: 'Call',
                  Icon: Phone,
                  highlighted: false,
                  disabled: !phone,
                  onPress: () => phone && Linking.openURL(`tel:${phone}`).catch(() => {}),
                },
                {
                  key: 'email',
                  label: 'Email',
                  Icon: Mail,
                  highlighted: false,
                  disabled: !lead.email,
                  onPress: () => lead.email && Linking.openURL(`mailto:${lead.email}`).catch(() => {}),
                },
                {
                  key: 'ai',
                  label: 'AI Coach',
                  Icon: Sparkles,
                  highlighted: true,
                  disabled: false,
                  onPress: () => onOpenAi(lead),
                },
                {
                  key: 'proposal',
                  label: 'Proposal',
                  Icon: FileText,
                  highlighted: false,
                  disabled: false,
                  onPress: () => onOpenProposal(lead),
                },
                {
                  key: 'stage',
                  label: 'Stage',
                  Icon: ArrowRightLeft,
                  highlighted: false,
                  disabled: !primaryNextStage,
                  onPress: () => primaryNextStage && onOpenStageTransition(lead, primaryNextStage),
                },
              ]
            ).map((act) => (
              <TouchableOpacity
                key={act.key}
                activeOpacity={0.78}
                disabled={act.disabled}
                onPress={act.onPress}
                style={{
                  flex: 1,
                  alignItems: 'center',
                  gap: 6,
                  opacity: act.disabled ? 0.42 : 1,
                }}
              >
                <View
                  style={{
                    width: 46,
                    height: 46,
                    borderRadius: 13,
                    backgroundColor: act.highlighted ? colors.accentBg : colors.cardMuted,
                    borderWidth: 1,
                    borderColor: act.highlighted ? colors.accentBorder : colors.borderSubtle,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <act.Icon size={19} color={act.highlighted ? colors.accent : colors.text} />
                </View>
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: act.highlighted ? '700' : '600',
                    color: act.highlighted ? colors.accent : colors.textMuted,
                  }}
                  numberOfLines={1}
                >
                  {_t(act.label)}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {/* Compact Secondary Shortcuts & Stage Moves */}
          <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, alignItems: 'center' }}>
            <TouchableOpacity
              onPress={() => onEdit(lead)}
              activeOpacity={0.78}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 11,
                paddingVertical: 6.5,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: colors.border,
                backgroundColor: colors.card,
              }}
            >
              <Edit3 size={12.5} color={colors.text} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{_t("Edit")}</Text>
            </TouchableOpacity>

            {phone ? (
              <TouchableOpacity
                onPress={() => Linking.openURL(`https://wa.me/${phone.replace(/\D/g, '')}`).catch(() => {})}
                activeOpacity={0.78}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 11,
                  paddingVertical: 6.5,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.border,
                  backgroundColor: colors.card,
                }}
              >
                <MessageSquare size={12.5} color={colors.success} />
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.text }}>{_t("WhatsApp")}</Text>
              </TouchableOpacity>
            ) : null}

            {!lead.is_converted ? (
              <TouchableOpacity
                onPress={() => onOpenConvert(lead)}
                activeOpacity={0.78}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 11,
                  paddingVertical: 6.5,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.accentBorder,
                  backgroundColor: colors.accentBg,
                }}
              >
                <ArrowRightLeft size={12.5} color={colors.accent} />
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.accent }}>{_t("Convert Deal")}</Text>
              </TouchableOpacity>
            ) : null}

            {allowedNext.map((next) => (
              <TouchableOpacity
                key={next}
                onPress={() => onOpenStageTransition(lead, next)}
                activeOpacity={0.78}
                style={{
                  paddingHorizontal: 11,
                  paddingVertical: 6.5,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: next === 'Lost' ? colors.dangerBorder : colors.border,
                  backgroundColor: colors.card,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: next === 'Lost' ? colors.danger : colors.text }}>
                  {`Move → ${_t(next)}`}
                </Text>
              </TouchableOpacity>
            ))}

            {stage === 'Lost' && onRecycleLead ? (
              <TouchableOpacity
                onPress={() => onRecycleLead(lead)}
                activeOpacity={0.78}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  paddingHorizontal: 11,
                  paddingVertical: 6.5,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: colors.warningBorder,
                  backgroundColor: colors.warningBg,
                }}
              >
                <RotateCcw size={12.5} color={colors.warning} />
                <Text style={{ fontSize: 12, fontWeight: '700', color: colors.warning }}>{_t("Recycle")}</Text>
              </TouchableOpacity>
            ) : null}
          </ScrollView>

          {/* Stitch 08 Segmented Tab Switcher */}
          <SegmentedControl
            value={tab}
            onChange={(k) => setTab(k as 'timeline' | 'attachments')}
            options={[
              { key: 'timeline', label: `${_t('Timeline')} (${timeline.length})` },
              { key: 'attachments', label: `${_t('Documents & KYC')} (${attachments.length})` },
            ]}
          />

          {tab === 'timeline' ? (
            <View style={{ gap: 12 }}>
              {/* Stitch 08 White Inline Activity Composer Card */}
              <Card style={{ gap: 12, padding: 14, borderRadius: 16, backgroundColor: colors.card }}>
                <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                  {(['Note', 'Call', 'Visit', 'Meeting', 'Email'] as const).map((t) => {
                    const active = actType === t;
                    return (
                      <TouchableOpacity
                        key={t}
                        onPress={() => setActType(t)}
                        activeOpacity={0.8}
                        style={{
                          paddingHorizontal: 14,
                          paddingVertical: 6.5,
                          borderRadius: 999,
                          backgroundColor: active ? colors.accent : colors.card,
                          borderWidth: 1,
                          borderColor: active ? colors.accent : colors.border,
                        }}
                      >
                        <Text style={{ fontSize: 12.5, fontWeight: '700', color: active ? '#FFFFFF' : colors.text }}>
                          {_t(t)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>

                {actType === 'Call' ? (
                  <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {['Answered', 'No Answer', 'Voicemail', 'Follow-up Scheduled'].map((oc) => {
                      const active = callOutcome === oc;
                      return (
                        <TouchableOpacity
                          key={oc}
                          onPress={() => setCallOutcome(oc)}
                          activeOpacity={0.8}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 999,
                            backgroundColor: active ? colors.primary : colors.cardMuted,
                            borderWidth: 1,
                            borderColor: active ? colors.primary : colors.borderSubtle,
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '600', color: active ? colors.primaryText : colors.textMuted }}>
                            {_t(oc)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                ) : null}

                {actType === 'Visit' ? (
                  <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                    {['Interested', 'Proposal Requested', 'Follow-up Required', 'Order Closed', 'Not Available'].map((oc) => {
                      const active = visitOutcome === oc;
                      return (
                        <TouchableOpacity
                          key={oc}
                          onPress={() => setVisitOutcome(oc)}
                          activeOpacity={0.8}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 5,
                            borderRadius: 999,
                            backgroundColor: active ? colors.primary : colors.cardMuted,
                            borderWidth: 1,
                            borderColor: active ? colors.primary : colors.borderSubtle,
                          }}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: '600', color: active ? colors.primaryText : colors.textMuted }}>
                            {_t(oc)}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </ScrollView>
                ) : null}

                <FieldInput
                  value={details}
                  onChangeText={setDetails}
                  placeholder={_t("Dictate or type follow-up notes...")}
                  multiline
                  speechFieldId={`lead-detail-note-${lead.id}`}
                />

                {lead.email ? (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: '500', color: colors.textMuted, flex: 1 }}>
                      {_t("Also email follow-up summary to client")}
                    </Text>
                    <Switch value={sendEmailClient} onValueChange={setSendEmailClient} />
                  </View>
                ) : null}

                <Button
                  title="Log Activity"
                  loading={postingAct}
                  onPress={handleLogActivity}
                />
              </Card>

              {/* Filter & Search Timeline */}
              <SearchBar
                value={timelineSearch}
                onChangeText={setTimelineSearch}
                placeholder={_t("Search interaction history...")}
                speechFieldId={`lead-timeline-search-${lead.id}`}
                style={{ height: 42 }}
              />
              <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                {TIMELINE_FILTERS.map((tf) => {
                  const active = timelineFilter === tf;
                  return (
                    <TouchableOpacity
                      key={tf}
                      onPress={() => setTimelineFilter(tf)}
                      activeOpacity={0.8}
                      style={{
                        paddingHorizontal: 11,
                        paddingVertical: 5.5,
                        borderRadius: 999,
                        borderWidth: 1,
                        borderColor: active ? colors.primary : colors.border,
                        backgroundColor: active ? colors.primary : colors.card,
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? colors.primaryText : colors.textMuted }}>
                        {_t(tf)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {loadingTimeline ? (
                <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center', paddingVertical: 12 }}>{_t("Loading timeline...")}</Text>
              ) : filteredTimeline.length === 0 ? (
                <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center', paddingVertical: 12 }}>{_t("No activity logged yet.")}</Text>
              ) : (
                filteredTimeline.map((item, idx) => {
                  const meta = renderTimelineIcon(item.activity_type || item.type);
                  const ItemIcon = meta.Icon;
                  const when = String(item.logged_at || item.created_at || '').trim();
                  return (
                    <Card
                      key={item.id || idx}
                      accentColor={meta.accent}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        gap: 12,
                        paddingVertical: 13,
                        paddingHorizontal: 13,
                        paddingLeft: meta.accent ? 16 : 13,
                        borderRadius: 14,
                      }}
                    >
                      <View
                        style={{
                          width: 38,
                          height: 38,
                          borderRadius: 11,
                          backgroundColor: meta.tintBg,
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <ItemIcon size={17} color={meta.tintFg} />
                      </View>
                      <View style={{ flex: 1, gap: 3 }}>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                          {item.activity_type || item.type || _t('Activity')}
                          {item.agent_name ? ` • ${item.agent_name}` : ''}
                        </Text>
                        <Text style={{ fontSize: 12.5, color: colors.textMuted, lineHeight: 17 }} numberOfLines={3}>
                          {item.details}{when ? ` • ${when}` : ''}
                        </Text>
                      </View>
                    </Card>
                  );
                })
              )}
            </View>
          ) : (
            <View style={{ gap: 12 }}>
              {/* Upload Attachment Box */}
              <Card style={{ gap: 10, padding: 14, borderRadius: 16, backgroundColor: colors.card }}>
                <Text style={{ fontSize: 13, fontWeight: '700', color: colors.text }}>{_t("Upload Document / File")}</Text>
                <ScrollView keyboardShouldPersistTaps="handled" horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                  {DOC_TYPES.map((dt) => {
                    const active = docType === dt;
                    return (
                      <TouchableOpacity
                        key={dt}
                        onPress={() => setDocType(dt)}
                        activeOpacity={0.8}
                        style={{
                          paddingHorizontal: 11,
                          paddingVertical: 5.5,
                          borderRadius: 999,
                          backgroundColor: active ? colors.accent : colors.cardMuted,
                          borderWidth: 1,
                          borderColor: active ? colors.accent : colors.borderSubtle,
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: '700', color: active ? '#FFFFFF' : colors.text }}>
                          {_t(dt)}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
                <FieldInput
                  value={attDesc}
                  onChangeText={setAttDesc}
                  placeholder={_t("Optional note about file...")}
                />
                <Button
                  title="Pick & Upload File"
                  loading={uploadingAtt}
                  icon={<Upload size={14} color={colors.primaryText} />}
                  onPress={handleUploadAttachment}
                />
              </Card>

              {loadingAtt ? (
                <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center' }}>{_t("Loading files...")}</Text>
              ) : attachments.length === 0 ? (
                <Text style={{ fontSize: 12, color: colors.textMuted, textAlign: 'center' }}>{_t("No attachments uploaded.")}</Text>
              ) : (
                attachments.map((att) => (
                  <Card key={att.id} accentColor={colors.accent} style={{ gap: 8, paddingLeft: 16, borderRadius: 14 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13.5, fontWeight: '700', color: colors.text }} numberOfLines={1}>
                          {att.file_name}
                        </Text>
                        <Text style={{ fontSize: 11.5, color: colors.textMuted }}>
                          {att.document_type || 'General'} • {att.file_size_formatted || ''} • {att.uploaded_by}
                        </Text>
                      </View>
                    </View>
                    {att.description ? (
                      <Text style={{ fontSize: 12, color: colors.textMuted }}>{att.description}</Text>
                    ) : null}
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <Button
                        title="Download / View"
                        variant="outline"
                        style={{ flex: 1, height: 34 }}
                        icon={<ExternalLink size={13} color={colors.accent} />}
                        onPress={() => handleOpenAttachment(att)}
                      />
                      <Button
                        title="Delete"
                        variant="outline"
                        style={{ height: 34, paddingHorizontal: 12, borderColor: colors.dangerBorder }}
                        icon={<Trash2 size={13} color={colors.danger} />}
                        onPress={() => handleDeleteAttachment(att)}
                      />
                    </View>
                  </Card>
                ))
              )}
            </View>
          )}
        </ScrollView>
      </Card>
    </KeyboardModal>
  );
};
