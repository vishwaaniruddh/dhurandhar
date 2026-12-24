import React, { useState, useEffect } from 'react';
import { 
  Globe, 
  MapPin, 
  Plus, 
  Search, 
  Edit3, 
  Trash2, 
  TrendingUp, 
  Award, 
  DollarSign, 
  Users, 
  RefreshCw, 
  Shield, 
  Check, 
  X, 
  Compass, 
  Building2, 
  BarChart3, 
  PieChart 
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useCRM } from '../context/CRMContext';
import { Card, Button, Input, Dialog, DialogHeader, DialogTitle, DialogFooter } from '../../../components/ui';
import { useI18n } from '../../../i18n/I18nContext';

export default function Territories() {
  const { t: _t } = useI18n();
  const { toast, currencySymbol, user } = useCRM();
  const isAdminOrManager = user?.role === 'Superadmin' || user?.role === 'Admin' || user?.role === 'Manager';

  const [activeTab, setActiveTab] = useState('report'); // 'report' | 'manage'
  const [reportData, setReportData] = useState(null);
  const [territories, setTerritories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');

  // Agents list for assignment
  const [agentsList, setAgentsList] = useState([]);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTerritory, setEditingTerritory] = useState(null);
  const [territoryForm, setTerritoryForm] = useState({
    name: '',
    code: '',
    assigned_agent: 'Unassigned',
    backup_agent: 'Unassigned',
    country_codes: '',
    state_or_city_keywords: '',
    description: '',
    is_active: true
  });
  const [saving, setSaving] = useState(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      // 1. Fetch territory reporting
      const repRes = await crmFetch(`${apiBaseUrl}/territories?action=report`);
      const repJson = await repRes.json();
      if (repJson && repJson.success) {
        setReportData(repJson);
      }

      // 2. Fetch all territories definitions
      const tRes = await crmFetch(`${apiBaseUrl}/territories`);
      const tJson = await tRes.json();
      if (tJson && tJson.success) {
        setTerritories(tJson.data || []);
      }

      // 3. Fetch active CRM agents (exclude HR-only Employees & disabled logins)
      const uRes = await crmFetch(`${apiBaseUrl}/users`);
      const uJson = await uRes.json();
      if (uJson && uJson.success && Array.isArray(uJson.data)) {
        const names = uJson.data
          .filter(u => Number(u.is_active ?? 1) !== 0 && ['Sales Associate', 'Manager', 'Admin'].includes(u.role) && (u.role === 'Admin' || !Array.isArray(u.assigned_apps) || u.assigned_apps.includes('crm')))
          .map(u => `${u.first_name} ${u.last_name}`.trim());
        setAgentsList(['Unassigned', ...new Set(names)]);
      }
    } catch (err) {
      console.error('Failed to load territories:', err);
      toast.error(_t("Failed to load territory data."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const openCreateModal = () => {
    setEditingTerritory(null);
    setTerritoryForm({
      name: '',
      code: '',
      assigned_agent: 'Unassigned',
      backup_agent: 'Unassigned',
      country_codes: '',
      state_or_city_keywords: '',
      description: '',
      is_active: true
    });
    setIsModalOpen(true);
  };

  const openEditModal = (t) => {
    setEditingTerritory(t);
    setTerritoryForm({
      name: t.name || '',
      code: t.code || '',
      assigned_agent: t.assigned_agent || 'Unassigned',
      backup_agent: t.backup_agent || 'Unassigned',
      country_codes: t.country_codes || '',
      state_or_city_keywords: t.state_or_city_keywords || '',
      description: t.description || '',
      is_active: t.is_active !== undefined ? t.is_active : true
    });
    setIsModalOpen(true);
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (!territoryForm.name.trim()) {
      toast.warning(_t("Please enter a territory name."));
      return;
    }

    setSaving(true);
    try {
      const payload = {
        ...territoryForm,
        id: editingTerritory ? editingTerritory.id : undefined
      };

      const res = await crmFetch(`${apiBaseUrl}/territories`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (data && data.success) {
        toast.success(data.message || 'Territory saved successfully.');
        setIsModalOpen(false);
        fetchData();
      } else {
        toast.error(data.error || 'Failed to save territory.');
      }
    } catch (err) {
      console.error('Error saving territory:', err);
      toast.error(_t("Network error saving territory."));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (t) => {
    if (!confirm(`Are you sure you want to remove territory "${t.name}"?`)) return;

    try {
      const res = await crmFetch(`${apiBaseUrl}/territories?id=${t.id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (data && data.success) {
        toast.success(`Removed territory "${t.name}".`);
        fetchData();
      } else {
        toast.error(data.error || 'Failed to delete territory.');
      }
    } catch (err) {
      console.error('Error deleting territory:', err);
      toast.error(_t("Network error deleting territory."));
    }
  };

  const summary = reportData?.summary || {
    total_territories: 0,
    total_revenue: 0,
    total_won_deals: 0,
    overall_win_rate: 0
  };

  const reportItems = (reportData?.report || []).filter(item => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      item.territory_name.toLowerCase().includes(q) ||
      (item.code || '').toLowerCase().includes(q) ||
      (item.assigned_agent || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="w-full space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="p-2.5 rounded-xl bg-blue-50 text-blue-700 border border-blue-200/60 shadow-2xs">
              <Globe className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-bold text-neutral-900 tracking-tight">
                {_t("Sales Territory & Region Management")}
              </h1>
              <p className="text-xs sm:text-sm text-neutral-500">
                {_t("Segment sales markets, automate geographic lead routing, and track regional revenue")}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isAdminOrManager && (
            <Button
              onClick={openCreateModal}
              className="bg-neutral-900 hover:bg-neutral-800 text-white gap-1.5 shadow-2xs text-xs"
            >
              <Plus className="h-4 w-4" />
              <span>{_t("Add Territory")}</span>
            </Button>
          )}

          <button
            onClick={fetchData}
            title={_t("Refresh Data")}
            className="p-2 rounded-lg border border-neutral-200 bg-white hover:bg-neutral-50 text-neutral-600 transition-colors cursor-pointer shadow-2xs"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin text-blue-600' : ''}`} />
          </button>
        </div>
      </div>

      {/* KPI Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-4 bg-white border border-neutral-200/80 shadow-xs rounded-xl">
          <div className="flex items-center justify-between text-xs text-neutral-500 mb-1">
            <span className="font-semibold uppercase tracking-wider text-[11px]">{_t("Total Regions")}</span>
            <Compass className="h-4 w-4 text-blue-500" />
          </div>
          <div className="text-2xl font-black text-neutral-900">
            {summary.total_territories}
          </div>
          <div className="text-[11px] text-neutral-400 mt-1">
            {_t("Active sales territories")}
          </div>
        </Card>

        <Card className="p-4 bg-white border border-neutral-200/80 shadow-xs rounded-xl">
          <div className="flex items-center justify-between text-xs text-neutral-500 mb-1">
            <span className="font-semibold uppercase tracking-wider text-[11px]">{_t("Regional Won Revenue")}</span>
            <DollarSign className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-black text-emerald-600">
            {currencySymbol}{summary.total_revenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}
          </div>
          <div className="text-[11px] text-emerald-600/80 font-medium mt-1">
            {_t("Across")} {summary.total_won_deals} {_t("closed-won deals")}
          </div>
        </Card>

        <Card className="p-4 bg-white border border-neutral-200/80 shadow-xs rounded-xl">
          <div className="flex items-center justify-between text-xs text-neutral-500 mb-1">
            <span className="font-semibold uppercase tracking-wider text-[11px]">{_t("Territory Win Rate")}</span>
            <Award className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="text-2xl font-black text-indigo-600">
            {summary.overall_win_rate}%
          </div>
          <div className="text-[11px] text-neutral-400 mt-1">
            {_t("Average conversion performance")}
          </div>
        </Card>

        <Card className="p-4 bg-white border border-neutral-200/80 shadow-xs rounded-xl">
          <div className="flex items-center justify-between text-xs text-neutral-500 mb-1">
            <span className="font-semibold uppercase tracking-wider text-[11px]">{_t("Auto-Routing Active")}</span>
            <Shield className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-2xl font-black text-neutral-900">
            100%
          </div>
          <div className="text-[11px] text-neutral-400 mt-1">
            {_t("Geographic phone & address resolver")}
          </div>
        </Card>
      </div>

      {/* Tabs & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-neutral-200 pb-2">
        <div className="flex gap-2">
          <button
            onClick={() => setActiveTab('report')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'report'
                ? 'bg-neutral-900 text-white shadow-2xs'
                : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>{_t("Territory Performance Report")}</span>
          </button>
          <button
            onClick={() => setActiveTab('manage')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all cursor-pointer ${
              activeTab === 'manage'
                ? 'bg-neutral-900 text-white shadow-2xs'
                : 'text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900'
            }`}
          >
            <MapPin className="h-3.5 w-3.5" />
            <span>{_t("Routing Rules & Settings (")}{territories.length})</span>
          </button>
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={_t("Search territories or agents...")}
            className="w-full text-xs pl-8 pr-3 py-1.5 rounded-lg border border-neutral-200 bg-white placeholder-neutral-400 focus:outline-none focus:ring-1 focus:ring-blue-500"
          />
        </div>
      </div>

      {/* Tab 1: Territory Performance Reporting */}
      {activeTab === 'report' && (
        <Card className="bg-white border border-neutral-200 rounded-xl overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-neutral-50 text-[11px] uppercase tracking-wider text-neutral-500 font-bold border-b border-neutral-200">
                <tr>
                  <th className="py-3 px-4">{_t("Territory / Region")}</th>
                  <th className="py-3 px-4">{_t("Assigned Representative")}</th>
                  <th className="py-3 px-4 text-center">{_t("Total Leads")}</th>
                  <th className="py-3 px-4 text-right">{_t("Open Pipeline")}</th>
                  <th className="py-3 px-4 text-right">{_t("Won Revenue")}</th>
                  <th className="py-3 px-4 text-center">{_t("Win Rate")}</th>
                  <th className="py-3 px-4 text-right">{_t("Avg Deal Size")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {reportItems.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-12 text-center text-xs text-neutral-400">
                      {_t("No territory reporting records match search filter.")}
                    </td>
                  </tr>
                ) : (
                  reportItems.map((item) => (
                    <tr key={item.territory_name} className="hover:bg-neutral-50/70 transition-colors">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <div className="w-6 h-6 rounded-md bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-700 font-bold text-[10px]">
                            {item.code || 'GL'}
                          </div>
                          <div>
                            <span className="font-bold text-neutral-900 block">
                              {item.territory_name}
                            </span>
                            {item.code && (
                              <span className="text-[10px] text-neutral-400 uppercase font-mono">
                                {_t("Code:")} {item.code}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-emerald-500" />
                          <span className="font-semibold text-neutral-800">
                            {item.assigned_agent}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-center font-bold text-neutral-900">
                        {item.total_leads}
                      </td>

                      <td className="py-3.5 px-4 text-right font-medium text-neutral-700">
                        {currencySymbol}{item.open_pipeline_value.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                        <span className="text-[10px] text-neutral-400 block font-normal">
                          {item.open_deals_count} {_t("active")}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-right font-bold text-emerald-600">
                        {currencySymbol}{item.won_revenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                        <span className="text-[10px] text-neutral-400 block font-normal">
                          {item.won_deals_count} {_t("won")}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        <div className="flex flex-col items-center gap-1">
                          <span className="font-bold text-neutral-900">
                            {item.win_rate}%
                          </span>
                          <div className="w-16 h-1.5 bg-neutral-200 rounded-full overflow-hidden">
                            <div 
                              className="h-full bg-indigo-600 rounded-full"
                              style={{ width: `${Math.min(100, item.win_rate)}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono text-neutral-800">
                        {currencySymbol}{item.avg_deal_size.toLocaleString(undefined, { maximumFractionDigits: 0 })}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Tab 2: Territory Routing Rules Management */}
      {activeTab === 'manage' && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {territories.map((t) => (
            <Card key={t.id} className="p-4 bg-white border border-neutral-200/90 rounded-xl shadow-xs hover:border-neutral-300 transition-all space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="p-2 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200/60 font-bold text-xs">
                    {t.code || 'TR'}
                  </div>
                  <div>
                    <h4 className="font-bold text-sm text-neutral-900">{t.name}</h4>
                    <span className="text-[11px] text-neutral-400">{t.total_leads} {_t("leads linked")}</span>
                  </div>
                </div>

                {isAdminOrManager && (
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => openEditModal(t)}
                      title={_t("Edit Territory")}
                      className="p-1 rounded text-neutral-400 hover:text-neutral-700 hover:bg-neutral-100 transition-colors cursor-pointer"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => handleDelete(t)}
                      title={_t("Delete Territory")}
                      className="p-1 rounded text-neutral-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {t.description && (
                <p className="text-xs text-neutral-600 line-clamp-2 leading-relaxed">
                  {t.description}
                </p>
              )}

              <div className="p-2.5 bg-neutral-50 rounded-lg border border-neutral-200/70 text-xs space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-neutral-500 font-medium">{_t("Auto-assigned Rep:")}</span>
                  <strong className="text-neutral-900">{t.assigned_agent || 'Unassigned'}</strong>
                </div>
                {t.country_codes && (
                  <div className="flex items-center justify-between">
                    <span className="text-neutral-500 font-medium">{_t("Country Codes:")}</span>
                    <span className="font-mono text-neutral-700">{t.country_codes}</span>
                  </div>
                )}
                {t.state_or_city_keywords && (
                  <div>
                    <span className="text-neutral-500 font-medium block mb-0.5">{_t("Matching Locations:")}</span>
                    <span className="text-[11px] text-neutral-600 line-clamp-1">
                      {t.state_or_city_keywords}
                    </span>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between text-[11px] pt-1 border-t border-neutral-100 text-neutral-500">
                <span>{_t("Active Pipeline:")} {currencySymbol}{t.active_pipeline_value.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                <span className="font-semibold text-emerald-600">{_t("Won:")} {currencySymbol}{t.won_revenue.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* CREATE / EDIT TERRITORY MODAL */}
      <Dialog open={isModalOpen} onClose={() => setIsModalOpen(false)} maxWidth="md">
        <DialogHeader>
          <DialogTitle>{editingTerritory ? `Edit Territory: ${editingTerritory.name}` : _t("Create New Territory")}</DialogTitle>
        </DialogHeader>

        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">{_t("Territory Name *")}</label>
              <Input
                required
                value={territoryForm.name}
                onChange={(e) => setTerritoryForm({ ...territoryForm, name: e.target.value })}
                placeholder={_t("e.g. North America (East)")}
                className="text-xs"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">{_t("Short Code")}</label>
              <Input
                value={territoryForm.code}
                onChange={(e) => setTerritoryForm({ ...territoryForm, code: e.target.value })}
                placeholder={_t("e.g. NA-EAST")}
                className="text-xs"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">{_t("Assigned Lead Representative")}</label>
            <select
              value={territoryForm.assigned_agent}
              onChange={(e) => setTerritoryForm({ ...territoryForm, assigned_agent: e.target.value })}
              className="w-full text-xs py-2 px-3 rounded-lg border border-neutral-300 bg-white font-medium"
            >
              {agentsList.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
            <p className="text-[11px] text-neutral-400">{_t("Incoming unassigned leads in this region will be automatically routed to this agent.")}</p>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">{_t("Matching Country Codes (ISO)")}</label>
            <Input
              value={territoryForm.country_codes}
              onChange={(e) => setTerritoryForm({ ...territoryForm, country_codes: e.target.value })}
              placeholder={_t("e.g. US, CA")}
              className="text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">{_t("Matching Cities / States Keywords")}</label>
            <Input
              value={territoryForm.state_or_city_keywords}
              onChange={(e) => setTerritoryForm({ ...territoryForm, state_or_city_keywords: e.target.value })}
              placeholder={_t("e.g. New York, Boston, Florida, Atlanta, Toronto")}
              className="text-xs"
            />
          </div>

          <div className="space-y-1">
            <label className="text-xs font-semibold text-neutral-700 uppercase tracking-wider">{_t("Description")}</label>
            <textarea
              rows={2}
              value={territoryForm.description}
              onChange={(e) => setTerritoryForm({ ...territoryForm, description: e.target.value })}
              placeholder={_t("Notes on region boundary or sales coverage...")}
              className="w-full text-xs p-2.5 rounded-lg border border-neutral-300 focus:outline-none focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setIsModalOpen(false)}>
              {_t("Cancel")}
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? _t("Saving...") : _t("Save Territory")}
            </Button>
          </DialogFooter>
        </form>
      </Dialog>
    </div>
  );
}

