import React, { useState, useEffect } from 'react';
import { 
  Clock, 
  MessageSquare, 
  Phone, 
  Mail, 
  Calendar, 
  CreditCard, 
  Layers, 
  FileText, 
  Paperclip, 
  CheckSquare, 
  Send, 
  Search, 
  Filter, 
  RefreshCw, 
  Check, 
  Eye, 
  Sparkles,
  ChevronDown,
  MapPin,
  Navigation
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useCRM } from '../context/CRMContext';
import { useI18n } from '../../../i18n/I18nContext';

function timeAgo(dateString) {
  if (!dateString) return '';
  try {
    const now = new Date();
    const normalized = dateString.includes('T') ? dateString : dateString.replace(' ', 'T');
    const date = new Date(normalized);
    const diffInSeconds = Math.floor((now - date) / 1000);
    if (diffInSeconds < 60) return 'Just now';
    const diffInMinutes = Math.floor(diffInSeconds / 60);
    if (diffInMinutes < 60) return `${diffInMinutes}m ago`;
    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours < 24) return `${diffInHours}h ago`;
    const diffInDays = Math.floor(diffInHours / 24);
    if (diffInDays < 7) return `${diffInDays}d ago`;
    return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return dateString;
  }
}

function formatDateHeader(dateString) {
  if (!dateString) return 'Previous Activities';
  try {
    const normalized = dateString.includes('T') ? dateString : dateString.replace(' ', 'T');
    const date = new Date(normalized);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);

    if (date.toDateString() === today.toDateString()) {
      return 'Today';
    }
    if (date.toDateString() === yesterday.toDateString()) {
      return 'Yesterday';
    }
    return date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
  } catch {
    return 'Recent';
  }
}

export default function UnifiedLeadTimeline({ lead, leadId, currencySymbol: propCurrencySymbol, onActivityLogged }) {
  const { t: _t } = useI18n();
  const crm = useCRM?.() || {};
  const toast = crm.toast || {
    success: (m) => console.log(m),
    error: (m) => console.error(m),
    warning: (m) => console.warn(m)
  };
  const currencySymbol = propCurrencySymbol || crm.currencySymbol || '₹';

  const currentLeadId = leadId || lead?.id;
  const leadEmail = lead?.email || '';

  const [timeline, setTimeline] = useState([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  // Quick Composer State
  const [composerType, setComposerType] = useState('Note'); // 'Note', 'Call', 'Visit', 'Meeting', 'Email'
  const [callOutcome, setCallOutcome] = useState('Connected');
  const [visitOutcome, setVisitOutcome] = useState('Interested');
  const [visitFollowup, setVisitFollowup] = useState('');
  const [visitAddress, setVisitAddress] = useState('');
  const [visitCoords, setVisitCoords] = useState(null);
  const [composerText, setComposerText] = useState('');
  const [sendClientEmail, setSendClientEmail] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [isComposerExpanded, setIsComposerExpanded] = useState(false);

  const fetchTimeline = async () => {
    if (!currentLeadId) return;
    setLoading(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/lead-activities?lead_id=${currentLeadId}&timeline=1`);
      const data = await res.json();
      if (data && data.success && Array.isArray(data.data)) {
        setTimeline(data.data);
      } else {
        setTimeline([]);
      }
    } catch (err) {
      console.error('Failed to load unified timeline:', err);
      toast.error(_t("Failed to load activity timeline."));
      setTimeline([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchTimeline();
  }, [currentLeadId]);

  const handlePostActivity = async (e) => {
    e.preventDefault();
    if (!composerText.trim()) {
      toast.warning(_t("Please enter activity notes."));
      return;
    }

    setSubmitting(true);
    try {
      let finalDetails = composerText.trim();
      if (composerType === 'Call') {
        finalDetails = `[Call Outcome: ${callOutcome}] ` + finalDetails;
      }

      let res;
      if (composerType === 'Visit') {
        res = await crmFetch(`${apiBaseUrl}/crm-visits`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'log_visit',
            lead_id: currentLeadId,
            visit_type: 'Site Visit',
            visit_status: 'Completed',
            outcome: visitOutcome,
            summary: finalDetails,
            next_followup_date: visitFollowup || null,
            checkin_lat: visitCoords?.lat ?? null,
            checkin_lng: visitCoords?.lng ?? null,
            checkin_address: visitAddress.trim() || null,
          }),
        });
      } else {
        res = await crmFetch(`${apiBaseUrl}/lead-activities`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lead_id: currentLeadId,
            activity_type: composerType,
            details: finalDetails
          })
        });
      }
      const data = await res.json();

      if (data.success) {
        toast.success(`${composerType} recorded in timeline.`);
        setComposerText('');
        setVisitAddress('');
        setVisitFollowup('');
        setVisitCoords(null);
        setIsComposerExpanded(false);

        // Optionally send customer update email
        if (sendClientEmail && leadEmail) {
          crmFetch(`${apiBaseUrl}/send-lead-email`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              lead_id: currentLeadId,
              template_key: 'lead_activity_update',
              activity_type: composerType,
              details: finalDetails
            })
          })
            .then(r => r.json())
            .then(emlRes => {
              if (emlRes.success) {
                toast.success(`Client update email dispatched to ${leadEmail}!`);
              }
            })
            .catch(() => {});
        }

        // Refresh feed
        fetchTimeline();
        if (onActivityLogged) onActivityLogged();
      } else {
        toast.error(data.error || 'Failed to record activity.');
      }
    } catch (err) {
      console.error('Error posting activity:', err);
      toast.error(_t("Network error recording activity."));
    } finally {
      setSubmitting(false);
    }
  };

  // Filter items
  const filteredTimeline = timeline.filter(item => {
    // 1. Category Filter
    if (activeCategory !== 'ALL') {
      if (activeCategory === 'activities' && !['note', 'call', 'meeting', 'visit'].includes(item.category)) {
        return false;
      }
      if (activeCategory === 'stage_change' && item.category !== 'stage_change') {
        return false;
      }
      if (activeCategory === 'payment' && item.category !== 'payment') {
        return false;
      }
      if (activeCategory === 'email' && item.category !== 'email') {
        return false;
      }
      if (activeCategory === 'docs' && !['proposal', 'attachment'].includes(item.category)) {
        return false;
      }
      if (activeCategory === 'task' && item.category !== 'task') {
        return false;
      }
    }

    // 2. Search query filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = (item.title || '').toLowerCase().includes(q);
      const matchDetails = (item.details || '').toLowerCase().includes(q);
      const matchActor = (item.actor || '').toLowerCase().includes(q);
      return matchTitle || matchDetails || matchActor;
    }

    return true;
  });

  // Group timeline by date header
  const groupedTimeline = {};
  filteredTimeline.forEach(item => {
    const header = formatDateHeader(item.timestamp);
    if (!groupedTimeline[header]) {
      groupedTimeline[header] = [];
    }
    groupedTimeline[header].push(item);
  });

  // Calculate category counts
  const counts = {
    all: timeline.length,
    activities: timeline.filter(t => ['note', 'call', 'meeting', 'visit'].includes(t.category)).length,
    stage_change: timeline.filter(t => t.category === 'stage_change').length,
    payment: timeline.filter(t => t.category === 'payment').length,
    email: timeline.filter(t => t.category === 'email').length,
    docs: timeline.filter(t => ['proposal', 'attachment'].includes(t.category)).length,
    task: timeline.filter(t => t.category === 'task').length,
  };

  const getItemVisuals = (item) => {
    switch (item.category) {
      case 'payment':
        return {
          icon: CreditCard,
          bg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
          badgeBg: 'bg-emerald-100/80 text-emerald-800 border-emerald-300',
          categoryLabel: 'Payment'
        };
      case 'stage_change':
        return {
          icon: Layers,
          bg: 'bg-purple-50 text-purple-700 border-purple-200',
          badgeBg: 'bg-purple-100/80 text-purple-800 border-purple-300',
          categoryLabel: 'Pipeline Stage'
        };
      case 'email':
        return {
          icon: Mail,
          bg: 'bg-sky-50 text-sky-700 border-sky-200',
          badgeBg: 'bg-sky-100/80 text-sky-800 border-sky-300',
          categoryLabel: 'Email'
        };
      case 'call':
        return {
          icon: Phone,
          bg: 'bg-teal-50 text-teal-700 border-teal-200',
          badgeBg: 'bg-teal-100/80 text-teal-800 border-teal-300',
          categoryLabel: 'Phone Call'
        };
      case 'visit':
        return {
          icon: MapPin,
          bg: 'bg-blue-50 text-blue-700 border-blue-200',
          badgeBg: 'bg-blue-100/80 text-blue-800 border-blue-300',
          categoryLabel: 'Field Visit'
        };
      case 'meeting':
        return {
          icon: Calendar,
          bg: 'bg-amber-50 text-amber-700 border-amber-200',
          badgeBg: 'bg-amber-100/80 text-amber-800 border-amber-300',
          categoryLabel: 'Meeting'
        };
      case 'proposal':
        return {
          icon: FileText,
          bg: 'bg-indigo-50 text-indigo-700 border-indigo-200',
          badgeBg: 'bg-indigo-100/80 text-indigo-800 border-indigo-300',
          categoryLabel: 'Proposal'
        };
      case 'attachment':
        return {
          icon: Paperclip,
          bg: 'bg-slate-100 text-slate-700 border-slate-200',
          badgeBg: 'bg-slate-100 text-slate-800 border-slate-300',
          categoryLabel: 'Document'
        };
      case 'task':
        return {
          icon: CheckSquare,
          bg: 'bg-rose-50 text-rose-700 border-rose-200',
          badgeBg: 'bg-rose-100/80 text-rose-800 border-rose-300',
          categoryLabel: 'Task'
        };
      default:
        return {
          icon: MessageSquare,
          bg: 'bg-neutral-100 text-neutral-700 border-neutral-200',
          badgeBg: 'bg-neutral-100 text-neutral-800 border-neutral-300',
          categoryLabel: 'Note'
        };
    }
  };

  return (
    <div className="flex flex-col h-full bg-white text-neutral-900">
      {/* 1. Quick Interaction Composer */}
      <div className="p-3 bg-neutral-50/80 border-b border-neutral-200/80 rounded-t-lg">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5">
            <span className="text-xs font-semibold text-neutral-800 flex items-center gap-1">
              <Sparkles className="h-3.5 w-3.5 text-neutral-600" />
              <span>{_t("Log Interaction")}</span>
            </span>
          </div>

          {/* Quick activity switcher */}
          <div className="flex bg-neutral-200/80 p-0.5 rounded-lg text-[11px] font-medium">
            {['Note', 'Call', 'Visit', 'Meeting', 'Email'].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => {
                  setComposerType(t);
                  setIsComposerExpanded(true);
                }}
                className={`px-2 py-0.5 rounded-md transition-all cursor-pointer ${
                  composerType === t 
                    ? 'bg-white text-neutral-900 font-semibold shadow-2xs' 
                    : 'text-neutral-600 hover:text-neutral-900'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <form onSubmit={handlePostActivity} className="space-y-2">
          {/* Call Outcome dropdown when Call is selected */}
          {composerType === 'Call' && (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-neutral-500 font-medium">{_t("Outcome:")}</span>
              <select
                value={callOutcome}
                onChange={(e) => setCallOutcome(e.target.value)}
                className="text-xs py-1 px-2 border border-neutral-300 rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
              >
                <option>{_t("Connected")}</option>
                <option>{_t("Left Voicemail")}</option>
                <option>{_t("No Answer / Busy")}</option>
                <option>{_t("Wrong Number")}</option>
                <option>{_t("Follow-up Needed")}</option>
              </select>
            </div>
          )}

          {composerType === 'Visit' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
              <select
                value={visitOutcome}
                onChange={(e) => setVisitOutcome(e.target.value)}
                className="text-xs py-1 px-2 border border-neutral-300 rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-blue-500 font-medium"
              >
                <option>{_t("Interested")}</option>
                <option>{_t("Proposal Requested")}</option>
                <option>{_t("Follow-up Required")}</option>
                <option>{_t("Order Closed")}</option>
                <option>{_t("Not Available")}</option>
                <option>{_t("Not Interested")}</option>
              </select>
              <input
                type="date"
                value={visitFollowup}
                onChange={(e) => setVisitFollowup(e.target.value)}
                title={_t("Next follow-up date")}
                className="text-xs py-1 px-2 border border-neutral-300 rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
              />
              <div className="sm:col-span-2 flex items-center gap-1.5">
                <input
                  type="text"
                  value={visitAddress}
                  onChange={(e) => setVisitAddress(e.target.value)}
                  placeholder={_t("Visit location / address")}
                  className="flex-1 text-xs py-1 px-2 border border-neutral-300 rounded-md bg-white focus:outline-none focus:ring-1 focus:ring-blue-500"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!navigator.geolocation) return;
                    navigator.geolocation.getCurrentPosition((pos) => {
                      const lat = Number(pos.coords.latitude.toFixed(7));
                      const lng = Number(pos.coords.longitude.toFixed(7));
                      setVisitCoords({ lat, lng });
                      setVisitAddress((prev) => prev || `GPS ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
                    });
                  }}
                  className="px-2 py-1 rounded-md border border-blue-200 bg-blue-50 text-blue-700 font-semibold text-[11px] inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Navigation className="h-3 w-3" />
                  {visitCoords ? _t("GPS Set") : _t("GPS")}
                </button>
              </div>
            </div>
          )}

          <div className="relative">
            <textarea
              rows={isComposerExpanded ? 3 : 2}
              value={composerText}
              onChange={(e) => setComposerText(e.target.value)}
              onFocus={() => setIsComposerExpanded(true)}
              placeholder={
                composerType === 'Call' 
                  ? _t("Summarize phone discussion, customer sentiment, and next actions...")
                  : composerType === 'Visit'
                  ? _t("Summarize client visit, site feedback, and follow-up actions...")
                  : composerType === 'Meeting'
                  ? 'Key takeaways, agenda items discussed, and follow-up commitments...'
                  : composerType === 'Email'
                  ? 'Recap of email communication or message drafted to client...'
                  : 'Write an internal note or interaction log about this lead...'
              }
              className="w-full text-xs p-2.5 rounded-lg border border-neutral-300 bg-white placeholder-neutral-400 focus:outline-none focus:ring-1 focus:ring-blue-500 transition-all resize-none shadow-2xs"
            />
          </div>

          {isComposerExpanded && (
            <div className="flex items-center justify-between pt-1">
              {leadEmail ? (
                <label className="flex items-center gap-1.5 cursor-pointer text-[11px] text-neutral-600">
                  <input
                    type="checkbox"
                    checked={sendClientEmail}
                    onChange={(e) => setSendClientEmail(e.target.checked)}
                    className="rounded border-neutral-300 text-blue-600 h-3.5 w-3.5 focus:ring-0"
                  />
                  <span>{_t("Send copy to customer (")}{leadEmail})</span>
                </label>
              ) : <div />}

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsComposerExpanded(false);
                    setComposerText('');
                  }}
                  className="px-2.5 py-1 text-xs text-neutral-500 hover:text-neutral-800 transition-colors cursor-pointer"
                >
                  {_t("Cancel")}
                </button>
                <button
                  type="submit"
                  disabled={submitting || !composerText.trim()}
                  className="px-3 py-1 bg-neutral-900 hover:bg-neutral-800 disabled:opacity-50 text-white rounded-md text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition-all cursor-pointer"
                >
                  <Send className="h-3 w-3" />
                  <span>{submitting ? _t("Posting...") : `Post ${composerType}`}</span>
                </button>
              </div>
            </div>
          )}
        </form>
      </div>

      {/* 2. Filter Bar & Search */}
      <div className="p-2.5 border-b border-neutral-100 bg-white space-y-2">
        {/* Search Input */}
        <div className="relative">
          <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={_t("Search timeline notes, emails, payments...")}
            className="w-full text-xs pl-8 pr-7 py-1.5 rounded-md border border-neutral-200 bg-neutral-50/50 placeholder-neutral-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
          <button
            onClick={fetchTimeline}
            title={_t("Refresh Timeline")}
            className="absolute right-2 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-neutral-700 transition-colors"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        </div>

        {/* Category Pills */}
        <div className="flex items-center gap-1 overflow-x-auto pb-1 text-[11px] no-scrollbar">
          {[
            { id: 'ALL', label: 'All', count: counts.all },
            { id: 'activities', label: 'Notes & Calls', count: counts.activities },
            { id: 'stage_change', label: 'Stages', count: counts.stage_change },
            { id: 'payment', label: 'Payments', count: counts.payment },
            { id: 'email', label: 'Emails', count: counts.email },
            { id: 'docs', label: 'Docs & Quotes', count: counts.docs },
            { id: 'task', label: 'Tasks', count: counts.task }
          ].map(tab => (
            <button
              key={tab.id}
              onClick={() => setActiveCategory(tab.id)}
              className={`shrink-0 px-2 py-0.5 rounded-full border text-[11px] font-medium transition-all cursor-pointer flex items-center gap-1 ${
                activeCategory === tab.id
                  ? 'bg-neutral-900 border-neutral-900 text-white font-semibold shadow-2xs'
                  : 'bg-neutral-50 border-neutral-200 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
              }`}
            >
              <span>{tab.label}</span>
              <span className={`text-[10px] px-1 py-0.2 rounded-full ${
                activeCategory === tab.id ? 'bg-neutral-700 text-neutral-100' : 'bg-neutral-200 text-neutral-600'
              }`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* 3. Chronological Visual Activity Stream */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-5">
        {loading && timeline.length === 0 ? (
          <div className="py-12 text-center text-xs text-neutral-400 flex flex-col items-center gap-2">
            <RefreshCw className="h-5 w-5 animate-spin text-blue-500" />
            <span>{_t("Loading chronological activity stream...")}</span>
          </div>
        ) : filteredTimeline.length === 0 ? (
          <div className="py-12 text-center text-xs text-neutral-400 italic">
            {searchQuery 
              ? `No timeline interactions matching "${searchQuery}".`
              : activeCategory !== 'ALL'
              ? `No ${activeCategory} logged for this record yet.`
              : 'No activity records found for this lead.'}
          </div>
        ) : (
          Object.keys(groupedTimeline).map(dateHeader => (
            <div key={dateHeader} className="space-y-3">
              {/* Date Header Badge */}
              <div className="sticky top-0 z-10 flex items-center gap-2">
                <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded bg-neutral-100 text-neutral-600 border border-neutral-200/80 shadow-2xs">
                  {dateHeader}
                </span>
                <div className="flex-1 h-px bg-neutral-200/70" />
              </div>

              {/* Items in this date group */}
              <div className="relative pl-6 space-y-3 before:absolute before:left-2.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-neutral-200/70">
                {groupedTimeline[dateHeader].map(item => {
                  const visuals = getItemVisuals(item);
                  const Icon = visuals.icon;

                  return (
                    <div 
                      key={item.id} 
                      className="relative bg-white rounded-xl border border-neutral-200/70 p-3 shadow-2xs hover:shadow-xs hover:border-neutral-300 transition-all text-xs"
                    >
                      {/* Timeline Node Icon Anchor */}
                      <div className={`absolute -left-6 top-3.5 w-5 h-5 rounded-full border flex items-center justify-center ${visuals.bg} shadow-2xs`}>
                        <Icon className="h-2.5 w-2.5" />
                      </div>

                      {/* Header Row */}
                      <div className="flex items-start justify-between gap-2 mb-1.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className={`px-1.5 py-0.2 rounded text-[10px] font-semibold border ${visuals.badgeBg}`}>
                            {visuals.categoryLabel}
                          </span>
                          <span className="font-semibold text-neutral-900">
                            {item.title}
                          </span>
                        </div>
                        <span className="text-[10.5px] text-neutral-400 shrink-0 font-medium" title={item.timestamp}>
                          {timeAgo(item.timestamp)}
                        </span>
                      </div>

                      {/* Payment Pill Badge highlight if payment */}
                      {item.category === 'payment' && item.metadata?.amount && (
                        <div className="mb-2 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold text-xs">
                          <span>{currencySymbol}{Number(item.metadata.amount).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                          <span className="font-normal text-[10px] text-emerald-600">{_t("via")} {item.metadata.payment_method}</span>
                        </div>
                      )}

                      {/* Description Body */}
                      <p className="text-neutral-700 whitespace-pre-wrap leading-relaxed text-[11.5px]">
                        {item.details}
                      </p>

                      {/* Footer Info Row */}
                      <div className="mt-2 pt-1.5 border-t border-neutral-100 flex items-center justify-between text-[10px] text-neutral-400">
                        <span className="flex items-center gap-1">
                          <span>{_t("By:")}</span>
                          <strong className="text-neutral-600 font-medium">{item.actor}</strong>
                        </span>

                        {item.category === 'email' && item.metadata?.open_count > 0 && (
                          <span className="flex items-center gap-1 text-emerald-600 font-medium">
                            <Eye className="h-3 w-3" />
                            <span>{_t("Opened")} {item.metadata.open_count}x</span>
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
