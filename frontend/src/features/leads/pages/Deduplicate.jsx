import React, { useState, useEffect } from 'react';
import { 
  GitMerge, 
  Search, 
  RefreshCw, 
  ShieldCheck, 
  AlertTriangle, 
  CheckCircle2, 
  Users, 
  Mail, 
  Phone, 
  Building, 
  ArrowRight, 
  Check, 
  Layers, 
  Sparkles,
  HelpCircle,
  Clock,
  MessageSquare,
  DollarSign,
  Tag
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useCRM } from '../context/CRMContext';
import {
  Card,
  Button,
  Badge,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from '../../../components/ui';
import { useI18n } from '../../../i18n/I18nContext';

export const Deduplicate = () => {
  const { t: _t } = useI18n();
  const { toast, currencySymbol } = useCRM();

  // Scan Criteria: 'all', 'email', 'phone', 'name'
  const [matchCriteria, setMatchCriteria] = useState('all');
  const [isScanning, setIsScanning] = useState(false);
  const [scanResult, setScanResult] = useState(null);

  // Merge Wizard Modal State
  const [activeCluster, setActiveCluster] = useState(null);
  const [primaryLeadId, setPrimaryLeadId] = useState(null);
  const [selectedFields, setSelectedFields] = useState({
    name: '',
    email: '',
    contact_number: '',
    value: 0,
    source: '',
    status: '',
    agent: '',
    remarks: '',
    tags: ''
  });
  const [valueMergeMode, setValueMergeMode] = useState('highest'); // 'highest', 'sum', 'primary'
  const [isMerging, setIsMerging] = useState(false);

  // Fetch duplicates from backend
  const runDuplicateScan = (criteria = matchCriteria) => {
    setIsScanning(true);
    crmFetch(`${apiBaseUrl}/leads?action=find_duplicates&match_by=${criteria}`)
      .then(res => res.json())
      .then(data => {
        if (data.success) {
          setScanResult(data);
        } else {
          toast.error(data.error || 'Failed to scan for duplicate leads.');
        }
      })
      .catch(err => {
        console.error('Scan error:', err);
        toast.error(_t("Network error scanning for duplicate leads."));
      })
      .finally(() => setIsScanning(false));
  };

  useEffect(() => {
    runDuplicateScan(matchCriteria);
  }, [matchCriteria]);

  // Open Merge Wizard for a cluster
  const handleOpenMergeWizard = (cluster) => {
    if (!cluster || !cluster.leads || cluster.leads.length < 2) return;
    setActiveCluster(cluster);

    // Default primary lead: the one with highest activities count or oldest/newest
    const sortedByEngagement = [...cluster.leads].sort((a, b) => (b.activities_count || 0) - (a.activities_count || 0));
    const defaultMaster = sortedByEngagement[0];
    setPrimaryLeadId(defaultMaster.id);

    // Collect union of tags
    const allTags = Array.from(new Set(
      cluster.leads
        .flatMap(l => (l.tags ? l.tags.split(',').map(t => t.trim()) : []))
        .filter(Boolean)
    )).join(', ');

    // Collect combined remarks
    const combinedRemarks = cluster.leads
      .map(l => l.remarks ? `[#${l.id} ${l.name}]: ${l.remarks}` : '')
      .filter(Boolean)
      .join(' | ');

    // Calculate highest and sum deal value
    const highestVal = Math.max(...cluster.leads.map(l => parseFloat(l.value) || 0));

    setSelectedFields({
      name: defaultMaster.name || '',
      email: defaultMaster.email || cluster.leads.find(l => l.email)?.email || '',
      contact_number: defaultMaster.contact_number || cluster.leads.find(l => l.contact_number)?.contact_number || '',
      value: highestVal,
      source: defaultMaster.source || cluster.leads[0].source || 'Website',
      status: defaultMaster.status || 'New',
      agent: defaultMaster.agent && defaultMaster.agent !== 'Unassigned' ? defaultMaster.agent : (cluster.leads.find(l => l.agent && l.agent !== 'Unassigned')?.agent || 'Unassigned'),
      remarks: combinedRemarks,
      tags: allTags
    });
  };

  // Re-calculate fields when primary lead selection changes in modal
  const handleSelectMasterRecord = (masterId) => {
    setPrimaryLeadId(masterId);
    if (!activeCluster) return;
    const master = activeCluster.leads.find(l => l.id === masterId);
    if (!master) return;

    setSelectedFields(prev => ({
      ...prev,
      name: master.name || prev.name,
      source: master.source || prev.source,
      status: master.status || prev.status,
      agent: master.agent && master.agent !== 'Unassigned' ? master.agent : prev.agent
    }));
  };

  // Submit Merge Action
  const handleConfirmMerge = async () => {
    if (!activeCluster || !primaryLeadId) return;

    const duplicateIds = activeCluster.leads
      .map(l => l.id)
      .filter(id => id !== primaryLeadId);

    if (duplicateIds.length === 0) {
      toast.warning(_t("No duplicate records selected to merge."));
      return;
    }

    setIsMerging(true);

    // Compute deal value according to merge mode
    let finalValue = parseFloat(selectedFields.value) || 0;
    if (valueMergeMode === 'sum') {
      finalValue = activeCluster.leads.reduce((acc, l) => acc + (parseFloat(l.value) || 0), 0);
    } else if (valueMergeMode === 'highest') {
      finalValue = Math.max(...activeCluster.leads.map(l => parseFloat(l.value) || 0));
    }

    try {
      const res = await crmFetch(`${apiBaseUrl}/leads?action=merge_leads`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          primary_lead_id: primaryLeadId,
          duplicate_lead_ids: duplicateIds,
          merged_fields: {
            ...selectedFields,
            value: finalValue
          }
        })
      });
      const data = await res.json();

      if (data.success) {
        toast.success(data.message || `Successfully merged ${duplicateIds.length} duplicate leads into Master Lead #${primaryLeadId}!`);
        setActiveCluster(null);
        // Refresh duplicate scan
        runDuplicateScan(matchCriteria);
      } else {
        toast.error(data.error || 'Failed to merge leads.');
      }
    } catch (err) {
      console.error('Merge error:', err);
      toast.error(_t("Network error executing lead merge."));
    } finally {
      setIsMerging(false);
    }
  };

  const clusters = scanResult?.clusters || [];

  return (
    <div className="w-full space-y-6 pb-12">
      {/* Page Title & Controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900">{_t("Lead Deduplication & Merge Tool")}</h1>
            <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-neutral-100 text-neutral-700 border border-neutral-200">
              {_t("Admin Tool")}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-neutral-500 mt-1">
            {_t("Scan your workspace for redundant records, compare contact data, and merge into unified customer records")}
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2.5">
          {/* Match Criteria Filter */}
          <div className="inline-flex rounded-lg border border-neutral-200 bg-white p-0.5 text-xs font-medium shadow-2xs">
            <button
              type="button"
              onClick={() => setMatchCriteria('all')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                matchCriteria === 'all' ? 'bg-neutral-900 text-white font-semibold shadow-xs' : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {_t("All Criteria")}
            </button>
            <button
              type="button"
              onClick={() => setMatchCriteria('email')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                matchCriteria === 'email' ? 'bg-neutral-900 text-white font-semibold shadow-xs' : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {_t("Email Only")}
            </button>
            <button
              type="button"
              onClick={() => setMatchCriteria('phone')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                matchCriteria === 'phone' ? 'bg-neutral-900 text-white font-semibold shadow-xs' : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {_t("Phone Only")}
            </button>
            <button
              type="button"
              onClick={() => setMatchCriteria('name')}
              className={`px-3 py-1.5 rounded-md transition-all cursor-pointer ${
                matchCriteria === 'name' ? 'bg-neutral-900 text-white font-semibold shadow-xs' : 'text-neutral-600 hover:text-neutral-900'
              }`}
            >
              {_t("Name Only")}
            </button>
          </div>

          <Button
            onClick={() => runDuplicateScan(matchCriteria)}
            disabled={isScanning}
            className="gap-1.5 h-9 text-xs shadow-xs"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
            <span>{isScanning ? _t("Scanning Workspace...") : _t("Rescan Duplicates")}</span>
          </Button>
        </div>
      </div>

      {/* KPI Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <Card className="p-4 bg-white border border-neutral-200/80 shadow-xs">
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold">{_t("Total Leads Scanned")}</span>
            <Users className="h-4 w-4 text-neutral-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-neutral-900">
            {scanResult ? scanResult.total_leads_scanned : '—'}
          </div>
          <div className="text-[11px] text-neutral-400 mt-1">{_t("Active workspace records")}</div>
        </Card>

        <Card className="p-4 bg-white border border-neutral-200/80 shadow-xs">
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold">{_t("Duplicate Clusters")}</span>
            <GitMerge className="h-4 w-4 text-amber-500" />
          </div>
          <div className="text-2xl font-bold font-mono text-amber-600">
            {scanResult ? scanResult.total_clusters : '—'}
          </div>
          <div className="text-[11px] text-neutral-400 mt-1">{_t("Groups requiring merge")}</div>
        </Card>

        <Card className="p-4 bg-white border border-neutral-200/80 shadow-xs">
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold">{_t("Redundant Leads")}</span>
            <Layers className="h-4 w-4 text-rose-500" />
          </div>
          <div className="text-2xl font-bold font-mono text-rose-600">
            {scanResult ? scanResult.total_redundant_leads : '—'}
          </div>
          <div className="text-[11px] text-neutral-400 mt-1">{_t("Extra copies to eliminate")}</div>
        </Card>

        <Card className="p-4 bg-white border border-neutral-200/80 shadow-xs">
          <div className="flex items-center justify-between text-neutral-500 mb-2">
            <span className="text-xs font-semibold">{_t("Workspace Health")}</span>
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-700">
            {scanResult ? `${scanResult.workspace_health_score}%` : '—'}
          </div>
          <div className="text-[11px] text-neutral-400 mt-1">{_t("Catalog data hygiene score")}</div>
        </Card>
      </div>

      {/* Main Content Area */}
      {isScanning ? (
        <Card className="p-12 text-center bg-white border border-neutral-200">
          <RefreshCw className="h-8 w-8 animate-spin mx-auto text-neutral-400 mb-3" />
          <h3 className="text-sm font-bold text-neutral-800">{_t("Analyzing Lead Records...")}</h3>
          <p className="text-xs text-neutral-500 mt-1">{_t("Matching against email addresses, phone digits, and company names.")}</p>
        </Card>
      ) : clusters.length === 0 ? (
        <Card className="p-12 text-center bg-white border border-neutral-200/80">
          <div className="h-12 w-12 bg-emerald-100 text-emerald-700 rounded-full flex items-center justify-center mx-auto mb-3">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h3 className="text-base font-bold text-neutral-900">{_t("Zero Duplicates Found!")}</h3>
          <p className="text-xs text-neutral-500 max-w-md mx-auto mt-1">
            {_t("Your CRM lead catalog is completely deduplicated under the current")} <strong>"{matchCriteria}"</strong> {_t("match criteria.")}
          </p>
          <div className="pt-4">
            <Button variant="outline" size="sm" onClick={() => runDuplicateScan('all')} className="text-xs">
              {_t("Rescan All Fields")}
            </Button>
          </div>
        </Card>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-neutral-600 px-1">
            <span>{_t("Showing")} {clusters.length} {_t("duplicate cluster")}{clusters.length === 1 ? '' : 's'}</span>
            <span className="text-neutral-400">{_t("Click \"Open Merge Wizard\" to consolidate records")}</span>
          </div>

          {clusters.map((cluster, cIdx) => (
            <Card key={cluster.cluster_id || cIdx} className="overflow-hidden border border-neutral-200 shadow-xs bg-white">
              {/* Cluster Header */}
              <div className="p-4 bg-neutral-50/70 border-b border-neutral-100 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-amber-100 text-amber-800 rounded-lg">
                    {cluster.match_field === 'email' ? (
                      <Mail className="h-4 w-4" />
                    ) : cluster.match_field === 'phone' ? (
                      <Phone className="h-4 w-4" />
                    ) : (
                      <Building className="h-4 w-4" />
                    )}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-neutral-900 text-sm">
                        {_t("Cluster #")}{cIdx + 1}: {cluster.match_value}
                      </span>
                      <Badge className="bg-amber-50 text-amber-800 border-amber-200 text-[10px] py-0 font-mono">
                        {cluster.count} {_t("Records Match on")} {cluster.match_field.toUpperCase()}
                      </Badge>
                    </div>
                    <p className="text-xs text-neutral-500 mt-0.5">
                      {_t("Identical")} {cluster.match_field} {_t("found across multiple active leads")}
                    </p>
                  </div>
                </div>

                <Button
                  size="sm"
                  onClick={() => handleOpenMergeWizard(cluster)}
                  className="gap-1.5 h-8 text-xs bg-neutral-900 text-white hover:bg-neutral-800"
                >
                  <GitMerge className="h-3.5 w-3.5" />
                  <span>{_t("Open Merge Wizard")}</span>
                </Button>
              </div>

              {/* Lead Cards Side-by-Side Grid */}
              <div className="p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {cluster.leads.map((lead, lIdx) => (
                  <div
                    key={lead.id}
                    className="p-3.5 rounded-xl border border-neutral-200 bg-white hover:border-neutral-300 transition-all text-xs space-y-2.5 relative"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="font-bold text-neutral-900 text-sm flex items-center gap-1.5">
                          <span>{lead.name}</span>
                          <span className="text-[10px] text-neutral-400 font-mono">#{lead.id}</span>
                        </div>
                        <div className="text-[11px] text-neutral-500 mt-0.5 font-mono">{lead.email || '—'}</div>
                      </div>
                      <Badge variant="outline" className="text-[10px] py-0">
                        {lead.status}
                      </Badge>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-neutral-100 text-[11px]">
                      <div>
                        <span className="text-neutral-400 block">{_t("Deal Value")}</span>
                        <span className="font-semibold text-neutral-800 font-mono">
                          {currencySymbol}{lead.value || 0}
                        </span>
                      </div>
                      <div>
                        <span className="text-neutral-400 block">{_t("Assigned Rep")}</span>
                        <span className="font-medium text-neutral-800 truncate block">
                          {lead.agent || 'Unassigned'}
                        </span>
                      </div>
                      <div>
                        <span className="text-neutral-400 block">{_t("Lead Source")}</span>
                        <span className="text-neutral-700">{lead.source || 'Website'}</span>
                      </div>
                      <div>
                        <span className="text-neutral-400 block">{_t("Touchpoints")}</span>
                        <span className="font-medium text-neutral-800 flex items-center gap-1">
                          <MessageSquare className="h-3 w-3 text-neutral-400" />
                          <span>{lead.activities_count || 0} {_t("activities")}</span>
                        </span>
                      </div>
                    </div>

                    {lead.tags && (
                      <div className="text-[10px] text-neutral-500 truncate pt-1">
                        <Tag className="h-2.5 w-2.5 inline mr-1 text-neutral-400" />
                        {lead.tags}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* MERGE WIZARD MODAL */}
      {activeCluster && (
        <Dialog open={!!activeCluster} onOpenChange={() => setActiveCluster(null)}>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs">
            <div className="bg-white rounded-xl shadow-2xl border border-neutral-200 w-full max-w-3xl overflow-hidden animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[92vh]">
              {/* Modal Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-100 bg-neutral-50/70">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-neutral-900 text-white rounded-lg shadow-xs">
                    <GitMerge className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-neutral-900">{_t("Merge Duplicate Leads Wizard")}</h2>
                    <p className="text-xs text-neutral-500">
                      {_t("Consolidate")} {activeCluster.leads.length} {_t("records matching on")} <strong>{activeCluster.match_value}</strong>
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setActiveCluster(null)}
                  className="text-neutral-400 hover:text-neutral-700 p-1.5 rounded-md transition-colors cursor-pointer"
                >
                  ✕
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 space-y-5 overflow-y-auto flex-1 text-xs">
                {/* 1. Master Record Selector */}
                <div>
                  <h3 className="text-xs font-bold text-neutral-900 uppercase tracking-wider mb-2 flex items-center gap-1.5">
                    <span>{_t("1. Select Master Record (Record to Keep)")}</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                    {activeCluster.leads.map(lead => {
                      const isMaster = primaryLeadId === lead.id;
                      return (
                        <div
                          key={lead.id}
                          onClick={() => handleSelectMasterRecord(lead.id)}
                          className={`p-3 rounded-xl border cursor-pointer transition-all ${
                            isMaster 
                              ? 'border-neutral-900 bg-neutral-50 ring-1 ring-neutral-900 shadow-xs' 
                              : 'border-neutral-200 hover:border-neutral-300 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-1.5">
                            <span className="font-bold text-neutral-900 font-mono">{_t("Lead #")}{lead.id}</span>
                            {isMaster && (
                              <Badge className="bg-neutral-900 text-white text-[9px] py-0">
                                {_t("Master")}
                              </Badge>
                            )}
                          </div>
                          <div className="font-semibold text-neutral-800 text-xs truncate">{lead.name}</div>
                          <div className="text-[11px] text-neutral-500 truncate">{lead.email || lead.contact_number || '—'}</div>
                          <div className="text-[11px] text-neutral-600 mt-2 flex items-center justify-between font-mono">
                            <span>{currencySymbol}{lead.value || 0}</span>
                            <span className="text-neutral-400 font-sans">{lead.activities_count || 0} {_t("acts")}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* 2. Field Value Selection Table */}
                <div>
                  <h3 className="text-xs font-bold text-neutral-900 uppercase tracking-wider mb-2">
                    {_t("2. Choose Merged Field Values")}
                  </h3>
                  <div className="border border-neutral-200 rounded-lg overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-neutral-100 text-neutral-700 font-semibold border-b border-neutral-200">
                        <tr>
                          <th className="p-2.5 w-1/4">{_t("Field")}</th>
                          <th className="p-2.5 w-1/2">{_t("Final Merged Value")}</th>
                          <th className="p-2.5 w-1/4">{_t("Quick Source Options")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-neutral-100">
                        {/* Lead Name */}
                        <tr className="hover:bg-neutral-50/60">
                          <td className="p-2.5 font-semibold text-neutral-800">{_t("Lead Name")}</td>
                          <td className="p-2.5">
                            <input
                              type="text"
                              className="w-full h-8 px-2 bg-white border border-neutral-200 rounded text-xs"
                              value={selectedFields.name}
                              onChange={(e) => setSelectedFields({ ...selectedFields, name: e.target.value })}
                            />
                          </td>
                          <td className="p-2.5">
                            <select
                              className="w-full h-8 px-1.5 bg-neutral-50 border border-neutral-200 rounded text-[11px]"
                              onChange={(e) => setSelectedFields({ ...selectedFields, name: e.target.value })}
                            >
                              {activeCluster.leads.map(l => (
                                <option key={l.id} value={l.name}>{_t("From #")}{l.id} ({l.name})</option>
                              ))}
                            </select>
                          </td>
                        </tr>

                        {/* Email */}
                        <tr className="hover:bg-neutral-50/60">
                          <td className="p-2.5 font-semibold text-neutral-800">{_t("Email Address")}</td>
                          <td className="p-2.5">
                            <input
                              type="text"
                              className="w-full h-8 px-2 bg-white border border-neutral-200 rounded text-xs"
                              value={selectedFields.email}
                              onChange={(e) => setSelectedFields({ ...selectedFields, email: e.target.value })}
                            />
                          </td>
                          <td className="p-2.5">
                            <select
                              className="w-full h-8 px-1.5 bg-neutral-50 border border-neutral-200 rounded text-[11px]"
                              onChange={(e) => setSelectedFields({ ...selectedFields, email: e.target.value })}
                            >
                              {activeCluster.leads.map(l => (
                                <option key={l.id} value={l.email || ''}>{_t("From #")}{l.id} ({l.email || 'none'})</option>
                              ))}
                            </select>
                          </td>
                        </tr>

                        {/* Phone */}
                        <tr className="hover:bg-neutral-50/60">
                          <td className="p-2.5 font-semibold text-neutral-800">{_t("Contact Number")}</td>
                          <td className="p-2.5">
                            <input
                              type="text"
                              className="w-full h-8 px-2 bg-white border border-neutral-200 rounded text-xs"
                              value={selectedFields.contact_number}
                              onChange={(e) => setSelectedFields({ ...selectedFields, contact_number: e.target.value })}
                            />
                          </td>
                          <td className="p-2.5">
                            <select
                              className="w-full h-8 px-1.5 bg-neutral-50 border border-neutral-200 rounded text-[11px]"
                              onChange={(e) => setSelectedFields({ ...selectedFields, contact_number: e.target.value })}
                            >
                              {activeCluster.leads.map(l => (
                                <option key={l.id} value={l.contact_number || ''}>{_t("From #")}{l.id} ({l.contact_number || 'none'})</option>
                              ))}
                            </select>
                          </td>
                        </tr>

                        {/* Deal Value */}
                        <tr className="hover:bg-neutral-50/60">
                          <td className="p-2.5 font-semibold text-neutral-800">{_t("Deal Value")}</td>
                          <td className="p-2.5">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-neutral-500">{currencySymbol}</span>
                              <input
                                type="number"
                                className="w-full h-8 px-2 bg-white border border-neutral-200 rounded text-xs font-mono"
                                value={selectedFields.value}
                                onChange={(e) => setSelectedFields({ ...selectedFields, value: e.target.value })}
                              />
                            </div>
                          </td>
                          <td className="p-2.5">
                            <select
                              className="w-full h-8 px-1.5 bg-neutral-50 border border-neutral-200 rounded text-[11px]"
                              value={valueMergeMode}
                              onChange={(e) => {
                                const mode = e.target.value;
                                setValueMergeMode(mode);
                                if (mode === 'sum') {
                                  const sum = activeCluster.leads.reduce((a, b) => a + (parseFloat(b.value) || 0), 0);
                                  setSelectedFields(prev => ({ ...prev, value: sum }));
                                } else if (mode === 'highest') {
                                  const max = Math.max(...activeCluster.leads.map(l => parseFloat(l.value) || 0));
                                  setSelectedFields(prev => ({ ...prev, value: max }));
                                }
                              }}
                            >
                              <option value="highest">{_t("Take Highest Value")}</option>
                              <option value="sum">{_t("Sum All Values")}</option>
                              <option value="primary">{_t("Keep Master Value")}</option>
                            </select>
                          </td>
                        </tr>

                        {/* Assigned Agent */}
                        <tr className="hover:bg-neutral-50/60">
                          <td className="p-2.5 font-semibold text-neutral-800">{_t("Assigned Agent")}</td>
                          <td className="p-2.5">
                            <input
                              type="text"
                              className="w-full h-8 px-2 bg-white border border-neutral-200 rounded text-xs"
                              value={selectedFields.agent}
                              onChange={(e) => setSelectedFields({ ...selectedFields, agent: e.target.value })}
                            />
                          </td>
                          <td className="p-2.5">
                            <select
                              className="w-full h-8 px-1.5 bg-neutral-50 border border-neutral-200 rounded text-[11px]"
                              onChange={(e) => setSelectedFields({ ...selectedFields, agent: e.target.value })}
                            >
                              {activeCluster.leads.map(l => (
                                <option key={l.id} value={l.agent || 'Unassigned'}>{_t("From #")}{l.id} ({l.agent})</option>
                              ))}
                            </select>
                          </td>
                        </tr>

                        {/* Tags */}
                        <tr className="hover:bg-neutral-50/60">
                          <td className="p-2.5 font-semibold text-neutral-800">{_t("Tags")}</td>
                          <td className="p-2.5" colSpan={2}>
                            <input
                              type="text"
                              className="w-full h-8 px-2 bg-white border border-neutral-200 rounded text-xs"
                              value={selectedFields.tags}
                              onChange={(e) => setSelectedFields({ ...selectedFields, tags: e.target.value })}
                              placeholder={_t("Combined tags from all leads")}
                            />
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* 3. Re-link Audit Notice */}
                <div className="p-3 bg-neutral-50 rounded-lg border border-neutral-200 space-y-1 text-[11px] text-neutral-600">
                  <div className="font-bold text-neutral-800 flex items-center gap-1.5">
                    <ShieldCheck className="h-4 w-4 text-emerald-600" />
                    <span>{_t("Consolidated Data & Touchpoint Safety")}</span>
                  </div>
                  <p>
                    {_t("All interaction logs, timeline notes, follow-up tasks, proposals, and payment receipts from the duplicate records will automatically transfer to Master Lead")} <strong>#{primaryLeadId}</strong>.
                  </p>
                  <p className="text-neutral-400">
                    {_t("The")} {activeCluster.leads.length - 1} {_t("redundant duplicate records will be safely archived (soft-deleted).")}
                  </p>
                </div>
              </div>

              {/* Modal Footer */}
              <div className="flex items-center justify-between px-6 py-3 border-t border-neutral-100 bg-neutral-50/70">
                <Button variant="outline" size="sm" onClick={() => setActiveCluster(null)} disabled={isMerging}>
                  {_t("Cancel")}
                </Button>

                <Button
                  size="sm"
                  onClick={handleConfirmMerge}
                  disabled={isMerging}
                  className="gap-1.5 text-xs bg-neutral-900 text-white hover:bg-neutral-800"
                >
                  <GitMerge className="h-3.5 w-3.5" />
                  <span>{isMerging ? _t("Merging Records...") : `Merge Leads into Master #${primaryLeadId}`}</span>
                </Button>
              </div>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
};

export default Deduplicate;

