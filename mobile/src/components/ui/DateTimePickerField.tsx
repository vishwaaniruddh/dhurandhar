import React, { useState, useMemo } from 'react';
import { View, Text, TouchableOpacity, Modal, ScrollView } from 'react-native';
import { Calendar, Clock, ChevronLeft, ChevronRight, X } from 'lucide-react-native';
import { useTheme } from '../../context/ThemeContext';
import { useI18n } from '../../i18n/I18nContext';

const WEEKDAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getTodayYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function parseYmd(val?: string | null): { y: number; m: number; d: number } | null {
  const s = String(val || '').trim();
  const match = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const y = parseInt(match[1], 10);
  const m = parseInt(match[2], 10) - 1;
  const d = parseInt(match[3], 10);
  if (m < 0 || m > 11 || d < 1 || d > 31) return null;
  return { y, m, d };
}

function parseTimeHm(val?: string | null): { h: number; min: number } {
  const s = String(val || '').trim();
  const match = s.match(/(\d{1,2}):(\d{2})/);
  if (!match) return { h: 9, min: 30 };
  const h = Math.max(0, Math.min(23, parseInt(match[1], 10) || 0));
  const min = Math.max(0, Math.min(59, parseInt(match[2], 10) || 0));
  return { h, min };
}

function format12h(h: number, min: number): string {
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${pad2(h12)}:${pad2(min)} ${ampm}`;
}

interface CalendarGridModalProps {
  visible: boolean;
  value?: string | null;
  onSelect: (ymd: string) => void;
  onClear?: () => void;
  onClose: () => void;
  title?: string;
}

export const CalendarModal: React.FC<CalendarGridModalProps> = ({
  visible,
  value,
  onSelect,
  onClear,
  onClose,
  title,
}) => {
  const { colors } = useTheme();
  const { t: _t } = useI18n();
  const todayStr = getTodayYmd();

  const initialParsed = parseYmd(value) || parseYmd(todayStr)!;
  const [viewYear, setViewYear] = useState(initialParsed.y);
  const [viewMonth, setViewMonth] = useState(initialParsed.m);
  const [showYearPicker, setShowYearPicker] = useState(false);

  React.useEffect(() => {
    if (visible) {
      const p = parseYmd(value) || parseYmd(todayStr)!;
      setViewYear(p.y);
      setViewMonth(p.m);
      setShowYearPicker(false);
    }
  }, [visible, value, todayStr]);

  const cells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    const jsDow = firstDay.getDay(); // 0=Sun..6=Sat
    const mondayOffset = jsDow === 0 ? 6 : jsDow - 1;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const out: Array<{ ymd: string | null; day: number | null }> = [];
    for (let i = 0; i < mondayOffset; i++) {
      out.push({ ymd: null, day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      out.push({ ymd: `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`, day: d });
    }
    while (out.length % 7 !== 0) {
      out.push({ ymd: null, day: null });
    }
    return out;
  }, [viewYear, viewMonth]);

  const years = useMemo(() => {
    const curY = new Date().getFullYear();
    const arr: number[] = [];
    for (let y = curY + 5; y >= curY - 75; y--) arr.push(y);
    return arr;
  }, []);

  const stepMonth = (delta: number) => {
    let m = viewMonth + delta;
    let y = viewYear;
    if (m < 0) {
      m = 11;
      y -= 1;
    } else if (m > 11) {
      m = 0;
      y += 1;
    }
    setViewMonth(m);
    setViewYear(y);
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.55)',
          justifyContent: 'center',
          padding: 18,
        }}
      >
        <View
          style={{
            backgroundColor: colors.card,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: colors.border,
            padding: 16,
            gap: 12,
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }}>
              {title || _t('Select Date')}
            </Text>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <X size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <TouchableOpacity
              onPress={() => stepMonth(-1)}
              style={{ padding: 8, borderRadius: 10, backgroundColor: colors.cardMuted }}
            >
              <ChevronLeft size={16} color={colors.text} />
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => setShowYearPicker((v) => !v)}
              style={{
                paddingHorizontal: 14,
                paddingVertical: 6,
                borderRadius: 10,
                backgroundColor: colors.accentBg,
                borderWidth: 1,
                borderColor: colors.accentBorder,
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: '800', color: colors.accent }}>
                {MONTH_NAMES[viewMonth]} {viewYear} ▾
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => stepMonth(1)}
              style={{ padding: 8, borderRadius: 10, backgroundColor: colors.cardMuted }}
            >
              <ChevronRight size={16} color={colors.text} />
            </TouchableOpacity>
          </View>

          {showYearPicker ? (
            <ScrollView style={{ maxHeight: 240 }} contentContainerStyle={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
              {years.map((y) => {
                const active = y === viewYear;
                return (
                  <TouchableOpacity
                    key={y}
                    onPress={() => {
                      setViewYear(y);
                      setShowYearPicker(false);
                    }}
                    style={{
                      width: '22%',
                      paddingVertical: 8,
                      borderRadius: 8,
                      alignItems: 'center',
                      backgroundColor: active ? colors.accent : colors.cardMuted,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: '700', color: active ? '#ffffff' : colors.text }}>
                      {y}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          ) : (
            <>
              <View style={{ flexDirection: 'row' }}>
                {WEEKDAY_LABELS.map((w) => (
                  <Text
                    key={w}
                    style={{
                      flex: 1,
                      textAlign: 'center',
                      fontSize: 11,
                      fontWeight: '700',
                      color: colors.textSubtle,
                      paddingBottom: 4,
                    }}
                  >
                    {w}
                  </Text>
                ))}
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {cells.map((cell, idx) => {
                  if (!cell.ymd || !cell.day) {
                    return <View key={idx} style={{ width: '14.285%', height: 38 }} />;
                  }
                  const isSel = cell.ymd === String(value || '').slice(0, 10);
                  const isToday = cell.ymd === todayStr;
                  return (
                    <TouchableOpacity
                      key={cell.ymd}
                      onPress={() => {
                        onSelect(cell.ymd!);
                        onClose();
                      }}
                      style={{
                        width: '14.285%',
                        height: 38,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 17,
                          alignItems: 'center',
                          justifyContent: 'center',
                          backgroundColor: isSel ? colors.accent : isToday ? colors.accentBg : 'transparent',
                          borderWidth: isToday && !isSel ? 1 : 0,
                          borderColor: colors.accent,
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 13,
                            fontWeight: isSel || isToday ? '800' : '600',
                            color: isSel ? '#ffffff' : isToday ? colors.accent : colors.text,
                          }}
                        >
                          {cell.day}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </>
          )}

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 }}>
            <TouchableOpacity
              onPress={() => {
                onSelect(todayStr);
                onClose();
              }}
              style={{ paddingHorizontal: 10, paddingVertical: 6 }}
            >
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.accent }}>{_t('Today')}</Text>
            </TouchableOpacity>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {onClear ? (
                <TouchableOpacity
                  onPress={() => {
                    onClear();
                    onClose();
                  }}
                  style={{ paddingHorizontal: 10, paddingVertical: 6 }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.danger }}>{_t('Clear')}</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity onPress={onClose} style={{ paddingHorizontal: 10, paddingVertical: 6 }}>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textMuted }}>{_t('Cancel')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
};

interface TimeGridModalProps {
  visible: boolean;
  value?: string | null;
  includeSeconds?: boolean;
  onSelect: (timeStr: string) => void;
  onClear?: () => void;
  onClose: () => void;
  title?: string;
}

export const TimePickerModal: React.FC<TimeGridModalProps> = ({
  visible,
  value,
  includeSeconds = false,
  onSelect,
  onClear,
  onClose,
  title,
}) => {
  const { colors } = useTheme();
  const { t: _t } = useI18n();
  const parsed = parseTimeHm(value);
  const [hour, setHour] = useState(parsed.h);
  const [minute, setMinute] = useState(parsed.min);
  const [exactMinutes, setExactMinutes] = useState(false);

  React.useEffect(() => {
    if (visible) {
      const p = parseTimeHm(value);
      setHour(p.h);
      setMinute(p.min);
      setExactMinutes(p.min % 5 !== 0);
    }
  }, [visible, value]);

  const hoursList = useMemo(() => Array.from({ length: 24 }, (_, i) => i), []);
  const minsList = useMemo(
    () => (exactMinutes ? Array.from({ length: 60 }, (_, i) => i) : Array.from({ length: 12 }, (_, i) => i * 5)),
    [exactMinutes]
  );

  const confirm = () => {
    const out = includeSeconds ? `${pad2(hour)}:${pad2(minute)}:00` : `${pad2(hour)}:${pad2(minute)}`;
    onSelect(out);
    onClose();
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View
        style={{
          flex: 1,
          backgroundColor: 'rgba(0,0,0,0.55)',
          justifyContent: 'center',
          padding: 18,
        }}
      >
        <View
          style={{
            backgroundColor: colors.card,
            borderRadius: 18,
            borderWidth: 1,
            borderColor: colors.border,
            padding: 16,
            gap: 12,
          }}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <Text style={{ fontSize: 15.5, fontWeight: '800', color: colors.text }}>
              {title || _t('Select Time')}
            </Text>
            <TouchableOpacity onPress={onClose} style={{ padding: 4 }}>
              <X size={18} color={colors.textMuted} />
            </TouchableOpacity>
          </View>

          <View
            style={{
              paddingVertical: 10,
              borderRadius: 12,
              backgroundColor: colors.accentBg,
              borderWidth: 1,
              borderColor: colors.accentBorder,
              alignItems: 'center',
            }}
          >
            <Text style={{ fontSize: 22, fontWeight: '800', color: colors.accent, fontVariant: ['tabular-nums'] }}>
              {pad2(hour)}:{pad2(minute)}
            </Text>
            <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.textMuted }}>
              {format12h(hour, minute)}
            </Text>
          </View>

          <View style={{ flexDirection: 'row', gap: 12, maxHeight: 220 }}>
            <View style={{ flex: 1, gap: 6 }}>
              <Text style={{ fontSize: 11, fontWeight: '800', color: colors.textSubtle, textAlign: 'center' }}>
                {_t('HOUR')}
              </Text>
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 4 }}>
                {hoursList.map((h) => {
                  const active = h === hour;
                  return (
                    <TouchableOpacity
                      key={h}
                      onPress={() => setHour(h)}
                      style={{
                        paddingVertical: 7,
                        borderRadius: 8,
                        alignItems: 'center',
                        backgroundColor: active ? colors.accent : colors.cardMuted,
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '700', color: active ? '#ffffff' : colors.text }}>
                        {pad2(h)} ({h >= 12 ? `${h % 12 || 12} PM` : `${h % 12 || 12} AM`})
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            <View style={{ flex: 1, gap: 6 }}>
              <TouchableOpacity onPress={() => setExactMinutes((v) => !v)}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: colors.accent, textAlign: 'center' }}>
                  {_t('MINUTE')} ({exactMinutes ? '1m' : '5m'} ▾)
                </Text>
              </TouchableOpacity>
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ gap: 4 }}>
                {minsList.map((m) => {
                  const active = m === minute;
                  return (
                    <TouchableOpacity
                      key={m}
                      onPress={() => setMinute(m)}
                      style={{
                        paddingVertical: 7,
                        borderRadius: 8,
                        alignItems: 'center',
                        backgroundColor: active ? colors.accent : colors.cardMuted,
                      }}
                    >
                      <Text style={{ fontSize: 13, fontWeight: '700', color: active ? '#ffffff' : colors.text }}>
                        :{pad2(m)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>
          </View>

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 }}>
            <TouchableOpacity
              onPress={() => {
                const now = new Date();
                setHour(now.getHours());
                setMinute(now.getMinutes());
                setExactMinutes(true);
              }}
              style={{ paddingHorizontal: 8, paddingVertical: 6 }}
            >
              <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.accent }}>{_t('Now')}</Text>
            </TouchableOpacity>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              {onClear ? (
                <TouchableOpacity
                  onPress={() => {
                    onClear();
                    onClose();
                  }}
                  style={{ paddingHorizontal: 8, paddingVertical: 6 }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.danger }}>{_t('Clear')}</Text>
                </TouchableOpacity>
              ) : null}
              <TouchableOpacity onPress={onClose} style={{ paddingHorizontal: 8, paddingVertical: 6 }}>
                <Text style={{ fontSize: 12.5, fontWeight: '700', color: colors.textMuted }}>{_t('Cancel')}</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={confirm}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 10,
                  backgroundColor: colors.accent,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: '800', color: '#ffffff' }}>{_t('Confirm')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
};

export const DatePickerField: React.FC<{
  label?: string;
  value?: string | null;
  onChange: (val: string) => void;
  placeholder?: string;
  clearable?: boolean;
  disabled?: boolean;
}> = ({ label, value, onChange, placeholder = 'Select Date', clearable = false, disabled = false }) => {
  const { colors } = useTheme();
  const { t: _t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <View style={{ gap: 5 }}>
      {label ? (
        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t(label)}</Text>
      ) : null}
      <TouchableOpacity
        activeOpacity={0.75}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={{
          minHeight: 44,
          borderRadius: 12,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.cardMuted,
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          opacity: disabled ? 0.55 : 1,
        }}
      >
        <Text
          style={{
            fontSize: 13.5,
            fontWeight: value ? '600' : '400',
            color: value ? colors.text : colors.textSubtle,
            fontVariant: ['tabular-nums'],
          }}
        >
          {value ? String(value).slice(0, 10) : _t(placeholder)}
        </Text>
        <Calendar size={16} color={colors.accent} />
      </TouchableOpacity>

      <CalendarModal
        visible={open}
        value={value}
        title={label ? _t(label) : _t('Select Date')}
        onSelect={onChange}
        onClear={clearable ? () => onChange('') : undefined}
        onClose={() => setOpen(false)}
      />
    </View>
  );
};

export const TimePickerField: React.FC<{
  label?: string;
  value?: string | null;
  onChange: (val: string) => void;
  includeSeconds?: boolean;
  placeholder?: string;
  clearable?: boolean;
  compact?: boolean;
  disabled?: boolean;
}> = ({
  label,
  value,
  onChange,
  includeSeconds = false,
  placeholder = 'Select Time',
  clearable = false,
  compact = false,
  disabled = false,
}) => {
  const { colors } = useTheme();
  const { t: _t } = useI18n();
  const [open, setOpen] = useState(false);

  return (
    <View style={{ gap: 5 }}>
      {label ? (
        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t(label)}</Text>
      ) : null}
      <TouchableOpacity
        activeOpacity={0.75}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={{
          minHeight: compact ? 36 : 44,
          borderRadius: compact ? 9 : 12,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.cardMuted,
          paddingHorizontal: compact ? 9 : 12,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 6,
          opacity: disabled ? 0.55 : 1,
        }}
      >
        <Text
          style={{
            fontSize: compact ? 12 : 13.5,
            fontWeight: value ? '600' : '400',
            color: value ? colors.text : colors.textSubtle,
            fontVariant: ['tabular-nums'],
          }}
        >
          {value ? String(value).slice(0, includeSeconds ? 8 : 5) : _t(placeholder)}
        </Text>
        <Clock size={compact ? 13 : 16} color={colors.accent} />
      </TouchableOpacity>

      <TimePickerModal
        visible={open}
        value={value}
        includeSeconds={includeSeconds}
        title={label ? _t(label) : _t('Select Time')}
        onSelect={onChange}
        onClear={clearable ? () => onChange('') : undefined}
        onClose={() => setOpen(false)}
      />
    </View>
  );
};

export const DateTimePickerField: React.FC<{
  label?: string;
  value?: string | null;
  onChange: (val: string) => void;
  includeSeconds?: boolean;
  clearable?: boolean;
}> = ({ label, value, onChange, includeSeconds = true, clearable = false }) => {
  const { colors } = useTheme();
  const { t: _t } = useI18n();
  const [calOpen, setCalOpen] = useState(false);
  const [timeOpen, setTimeOpen] = useState(false);

  const curDate = value ? String(value).slice(0, 10) : '';
  const curTime = value && String(value).length >= 16 ? String(value).slice(11, includeSeconds ? 19 : 16) : '';

  const applyDate = (d: string) => {
    const t = curTime || (includeSeconds ? '10:00:00' : '10:00');
    onChange(d ? `${d} ${t}` : '');
  };

  const applyTime = (t: string) => {
    const d = curDate || getTodayYmd();
    onChange(t ? `${d} ${t}` : '');
  };

  return (
    <View style={{ gap: 5 }}>
      {label ? (
        <Text style={{ fontSize: 12, fontWeight: '700', color: colors.textMuted }}>{_t(label)}</Text>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setCalOpen(true)}
          style={{
            flex: 1.2,
            minHeight: 44,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.cardMuted,
            paddingHorizontal: 10,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: curDate ? '600' : '400', color: curDate ? colors.text : colors.textSubtle }}>
            {curDate || _t('Pick Date')}
          </Text>
          <Calendar size={15} color={colors.accent} />
        </TouchableOpacity>
        <TouchableOpacity
          activeOpacity={0.75}
          onPress={() => setTimeOpen(true)}
          style={{
            flex: 1,
            minHeight: 44,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.cardMuted,
            paddingHorizontal: 10,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: curTime ? '600' : '400', color: curTime ? colors.text : colors.textSubtle }}>
            {curTime ? curTime.slice(0, 5) : _t('Pick Time')}
          </Text>
          <Clock size={15} color={colors.accent} />
        </TouchableOpacity>
      </View>

      <CalendarModal
        visible={calOpen}
        value={curDate}
        title={label ? _t(label) : _t('Select Date')}
        onSelect={applyDate}
        onClear={clearable ? () => onChange('') : undefined}
        onClose={() => setCalOpen(false)}
      />
      <TimePickerModal
        visible={timeOpen}
        value={curTime}
        includeSeconds={includeSeconds}
        title={label ? _t(label) : _t('Select Time')}
        onSelect={applyTime}
        onClose={() => setTimeOpen(false)}
      />
    </View>
  );
};
