import React, { useState, useEffect } from 'react';
import { 
  Zap, 
  Clock, 
  Users, 
  Mail, 
  Play, 
  CheckCircle2, 
  AlertCircle, 
  RefreshCw, 
  Plus, 
  Settings, 
  Sparkles, 
  ArrowRight,
  TrendingUp,
  ShieldCheck,
  Check,
  Edit2,
  Trash2,
  UserCheck
} from 'lucide-react';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  Button,
  Badge,
  Input,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter
} from '../../../components/ui';
import { crmFetch, apiBaseUrl } from '../../../utils/env.js';
import { useToast } from '../../../components/NotificationContext';
import { useI18n } from '../../../i18n/I18nContext';

export default function Workflows() {
  const { t: _t } = useI18n();
  const toast = useToast();

  const [workflows, setWorkflows] = useState([]);
  const [stats, setStats] = useState({
    total_workflows: 0,
    active_workflows: 0,
    total_executions: 0,
    recent_24h_runs: 0
  });
  const [agents, setAgents] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [runningEngine, setRunningEngine] = useState(false);
  const [activeTab, setActiveTab] = useState('rules'); // 'rules' | 'agents' | 'logs'

  // Edit Workflow Modal
  const [editingWorkflow, setEditingWorkflow] = useState(null);
  const [editForm, setEditForm] = useState({
    name: '',
    description: '',
    inactivity_days: 3,
    task_priority: 'High',
    assignment_mode: 'round_robin',
    email_subject: '',
    email_body: ''
  });

  const fetchData = async () => {
    setLoading(true);
    try {
      const [wfRes, agRes, logRes] = await Promise.all([
        crmFetch(`${apiBaseUrl}/workflows`).then(r => r.json()),
        crmFetch(`${apiBaseUrl}/workflows?action=agents`).then(r => r.json()),
        crmFetch(`${apiBaseUrl}/workflows?action=logs`).then(r => r.json())
      ]);

      if (wfRes.success) {
        setWorkflows(wfRes.data || []);
        if (wfRes.stats) setStats(wfRes.stats);
      }
      if (agRes.success) {
        setAgents(agRes.data || []);
      }
      if (logRes.success) {
        setLogs(logRes.data || []);
      }
    } catch (err) {
      console.error("Error loading workflow configuration:", err);
      toast.error(_t("Failed to load workflows configuration."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleToggleActive = async (wf) => {
    const updatedStatus = wf.is_active == 1 ? 0 : 1;
    try {
      const res = await crmFetch(`${apiBaseUrl}/workflows`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: wf.id,
          is_active: updatedStatus
        })
      }).then(r => r.json());

      if (res.success) {
        toast.success(`Workflow "${wf.name}" ${updatedStatus ? 'activated' : 'paused'}.`);
        setWorkflows(prev => prev.map(w => w.id === wf.id ? { ...w, is_active: updatedStatus } : w));
        setStats(prev => ({
          ...prev,
          active_workflows: updatedStatus ? prev.active_workflows + 1 : prev.active_workflows - 1
        }));
      } else {
        toast.error(res.error || "Failed to update workflow.");
      }
    } catch (err) {
      toast.error(_t("Network error toggling workflow."));
    }
  };

  const handleRunEngineNow = async () => {
    setRunningEngine(true);
    try {
      const res = await crmFetch(`${apiBaseUrl}/workflows?action=run_engine`, {
        method: 'POST'
      }).then(r => r.json());

      if (res.success) {
        toast.success(res.message || "Automated Workflow Engine executed successfully!");
        fetchData();
      } else {
        toast.error(res.error || "Engine execution failed.");
      }
    } catch (err) {
      toast.error(_t("Failed to run workflow engine."));
    } finally {
      setRunningEngine(false);
    }
  };

  const openEditModal = (wf) => {
    setEditingWorkflow(wf);
    const cond = wf.conditions || {};
    const pay = wf.payload || {};
    setEditForm({
      name: wf.name || '',
      description: wf.description || '',
      inactivity_days: cond.inactivity_days || 3,
      task_priority: cond.task_priority || 'High',
      assignment_mode: cond.mode || 'round_robin',
      email_subject: pay.subject || '',
      email_body: pay.body_template || ''
    });
  };

  const handleSaveWorkflow = async (e) => {
    e.preventDefault();
    if (!editingWorkflow) return;

    try {
      const updatedConditions = { ...(editingWorkflow.conditions || {}) };
      const updatedPayload = { ...(editingWorkflow.payload || {}) };

      if (editingWorkflow.workflow_type === 'auto_reminder') {
        updatedConditions.inactivity_days = parseInt(editForm.inactivity_days, 10) || 3;
        updatedConditions.task_priority = editForm.task_priority;
      } else if (editingWorkflow.workflow_type === 'assignment_rule') {
        updatedConditions.mode = editForm.assignment_mode;
      } else if (editingWorkflow.workflow_type === 'trigger_email') {
        updatedPayload.subject = editForm.email_subject;
        updatedPayload.body_template = editForm.email_body;
      }

      const res = await crmFetch(`${apiBaseUrl}/workflows`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingWorkflow.id,
          name: editForm.name,
          description: editForm.description,
          conditions: updatedConditions,
          payload: updatedPayload
        })
      }).then(r => r.json());

      if (res.success) {
        toast.success(_t("Workflow rule saved successfully."));
        setEditingWorkflow(null);
        fetchData();
      } else {
        toast.error(res.error || "Failed to save workflow.");
      }
    } catch (err) {
      toast.error(_t("Error saving workflow."));
    }
  };

  // Group workflows by phase
  const autoReminderWf = workflows.find(w => w.workflow_type === 'auto_reminder');
  const assignmentWf = workflows.find(w => w.workflow_type === 'assignment_rule');
  const triggerEmailWfs = workflows.filter(w => w.workflow_type === 'trigger_email');

  return (
    <div className="w-full space-y-6 pb-12">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-neutral-200 dark:border-neutral-800 pb-5">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-lg bg-amber-500/10 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold">
              <Zap className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                {_t("Automated Workflow Engine")}
                <Badge variant="outline" className="text-[11px] font-normal border-amber-300 text-amber-700 dark:text-amber-400 bg-amber-50/50 dark:bg-amber-950/20">
                  {_t("Enterprise Automation")}
                </Badge>
              </h1>
              <p className="text-xs text-neutral-500 mt-0.5">
                {_t("Industry-grade process flows: Stale Deal Auto-Reminders, Round-Robin Lead Assignment & Triggered Emails.")}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={fetchData}
            disabled={loading}
            className="h-8.5 text-xs gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{_t("Refresh")}</span>
          </Button>

          <Button
            size="sm"
            onClick={handleRunEngineNow}
            disabled={runningEngine}
            className="h-8.5 text-xs gap-1.5 bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900 shadow-sm font-medium"
          >
            <Play className={`h-3.5 w-3.5 ${runningEngine ? 'animate-pulse' : ''}`} />
            <span>{runningEngine ? _t("Running Engine...") : _t("Run Workflows Now")}</span>
          </Button>
        </div>
      </div>

      {/* KPI Metrics */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <Card className="border border-neutral-200/80 dark:border-neutral-800 shadow-2xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">{_t("Active Rules")}</p>
              <h3 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 mt-0.5">
                {stats.active_workflows} <span className="text-xs font-normal text-neutral-400">/ {stats.total_workflows}</span>
              </h3>
            </div>
            <div className="h-8 w-8 rounded-md bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 flex items-center justify-center">
              <ShieldCheck className="h-4.5 w-4.5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-neutral-200/80 dark:border-neutral-800 shadow-2xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">{_t("Lifetime Runs")}</p>
              <h3 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 mt-0.5 font-mono">
                {stats.total_executions}
              </h3>
            </div>
            <div className="h-8 w-8 rounded-md bg-blue-50 dark:bg-blue-950/30 text-blue-600 flex items-center justify-center">
              <TrendingUp className="h-4.5 w-4.5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-neutral-200/80 dark:border-neutral-800 shadow-2xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">{_t("Runs (Last 24h)")}</p>
              <h3 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 mt-0.5 font-mono">
                {stats.recent_24h_runs}
              </h3>
            </div>
            <div className="h-8 w-8 rounded-md bg-amber-50 dark:bg-amber-950/30 text-amber-600 flex items-center justify-center">
              <Clock className="h-4.5 w-4.5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border border-neutral-200/80 dark:border-neutral-800 shadow-2xs">
          <CardContent className="p-4 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-neutral-500 uppercase tracking-wider">{_t("Active Reps")}</p>
              <h3 className="text-xl font-bold text-neutral-900 dark:text-neutral-100 mt-0.5">
                {agents.length} <span className="text-xs font-normal text-neutral-400">{_t("Reps in Pool")}</span>
              </h3>
            </div>
            <div className="h-8 w-8 rounded-md bg-purple-50 dark:bg-purple-950/30 text-purple-600 flex items-center justify-center">
              <Users className="h-4.5 w-4.5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-1.5 border-b border-neutral-200 dark:border-neutral-800 pb-2">
        <button
          onClick={() => setActiveTab('rules')}
          className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
            activeTab === 'rules'
              ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 shadow-xs'
              : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
          }`}
        >
          {_t("Workflow Rules & Engines (3 Phases)")}
        </button>

        <button
          onClick={() => setActiveTab('agents')}
          className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'agents'
              ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 shadow-xs'
              : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
          }`}
        >
          <span>{_t("Sales Agent Capacity Pool")}</span>
          <span className="text-[10px] px-1.5 py-0.2 bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-full font-mono">
            {agents.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('logs')}
          className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer flex items-center gap-1.5 ${
            activeTab === 'logs'
              ? 'bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 shadow-xs'
              : 'text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800'
          }`}
        >
          <span>{_t("Execution Audit Trail")}</span>
          <span className="text-[10px] px-1.5 py-0.2 bg-neutral-200 dark:bg-neutral-700 text-neutral-800 dark:text-neutral-200 rounded-full font-mono">
            {logs.length}
          </span>
        </button>
      </div>

      {/* TAB 1: WORKFLOW RULES (3 PHASES) */}
      {activeTab === 'rules' && (
        <div className="space-y-5">
          {/* PHASE 1: AUTO REMINDERS */}
          <Card className="border border-neutral-200 dark:border-neutral-800 shadow-xs">
            <CardHeader className="pb-3 border-b border-neutral-100 dark:border-neutral-800 flex flex-row items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold">
                  <Clock className="h-4.5 w-4.5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider">{_t("Phase 1")}</span>
                    <CardTitle className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                      {_t("Auto-Reminders & Inactivity Follow-ups")}
                    </CardTitle>
                  </div>
                  <CardDescription className="text-xs text-neutral-500">
                    {_t("Automated cron inspection that identifies leads with zero touchpoints and generates actionable tasks for assigned agents.")}
                  </CardDescription>
                </div>
              </div>

              {autoReminderWf && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openEditModal(autoReminderWf)}
                    className="h-7 text-xs gap-1"
                  >
                    <Edit2 className="h-3 w-3" /> {_t("Configure")}
                  </Button>
                  <Button
                    size="sm"
                    variant={autoReminderWf.is_active == 1 ? 'default' : 'outline'}
                    onClick={() => handleToggleActive(autoReminderWf)}
                    className={`h-7 text-xs ${autoReminderWf.is_active == 1 ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'text-neutral-500'}`}
                  >
                    {autoReminderWf.is_active == 1 ? _t("Active") : _t("Paused")}
                  </Button>
                </div>
              )}
            </CardHeader>
            <CardContent className="p-4 text-xs space-y-3 bg-neutral-50/40 dark:bg-neutral-900/20">
              {autoReminderWf ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 bg-white dark:bg-neutral-950 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-[11px] font-semibold text-neutral-500 block">{_t("Trigger Condition")}</span>
                    <p className="font-semibold text-neutral-900 dark:text-neutral-100 mt-1">
                      {_t("No Activity for")} <span className="text-amber-600 font-bold">{autoReminderWf.conditions?.inactivity_days || 3}{_t("+ days")}</span>
                    </p>
                    <span className="text-[11px] text-neutral-400 mt-0.5 block">{_t("Applies to all active pipeline stages")}</span>
                  </div>

                  <div className="p-3 bg-white dark:bg-neutral-950 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-[11px] font-semibold text-neutral-500 block">{_t("Automated Action")}</span>
                    <p className="font-semibold text-neutral-900 dark:text-neutral-100 mt-1">
                      {_t("Create")} <span className="text-blue-600 font-bold">{autoReminderWf.conditions?.task_priority || 'High'} {_t("Priority")}</span> {_t("Task")}
                    </p>
                    <span className="text-[11px] text-neutral-400 mt-0.5 block">{_t("Assigned to deal's primary sales rep")}</span>
                  </div>

                  <div className="p-3 bg-white dark:bg-neutral-950 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-[11px] font-semibold text-neutral-500 block">{_t("Execution Statistics")}</span>
                    <p className="font-semibold text-neutral-900 dark:text-neutral-100 mt-1 font-mono">
                      {autoReminderWf.execution_count || 0} {_t("tasks created")}
                    </p>
                    <span className="text-[11px] text-neutral-400 mt-0.5 block">
                      {_t("Last run:")} {autoReminderWf.last_run_at ? new Date(autoReminderWf.last_run_at).toLocaleString() : 'Never'}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-neutral-400">{_t("Workflow rule not found.")}</p>
              )}
            </CardContent>
          </Card>

          {/* PHASE 2: ASSIGNMENT RULES */}
          <Card className="border border-neutral-200 dark:border-neutral-800 shadow-xs">
            <CardHeader className="pb-3 border-b border-neutral-100 dark:border-neutral-800 flex flex-row items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center font-bold">
                  <Users className="h-4.5 w-4.5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-blue-600 dark:text-blue-400 uppercase tracking-wider">{_t("Phase 2")}</span>
                    <CardTitle className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                      {_t("Intelligent Lead Assignment Rules")}
                    </CardTitle>
                  </div>
                  <CardDescription className="text-xs text-neutral-500">
                    {_t("Automated routing of incoming prospects via Round-Robin distribution or Load-Balanced agent capacity algorithms.")}
                  </CardDescription>
                </div>
              </div>

              {assignmentWf && (
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => openEditModal(assignmentWf)}
                    className="h-7 text-xs gap-1"
                  >
                    <Edit2 className="h-3 w-3" /> {_t("Configure")}
                  </Button>
                  <Button
                    size="sm"
                    variant={assignmentWf.is_active == 1 ? 'default' : 'outline'}
                    onClick={() => handleToggleActive(assignmentWf)}
                    className={`h-7 text-xs ${assignmentWf.is_active == 1 ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'text-neutral-500'}`}
                  >
                    {assignmentWf.is_active == 1 ? _t("Active") : _t("Paused")}
                  </Button>
                </div>
              )}
            </CardHeader>
            <CardContent className="p-4 text-xs space-y-3 bg-neutral-50/40 dark:bg-neutral-900/20">
              {assignmentWf ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 bg-white dark:bg-neutral-950 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-[11px] font-semibold text-neutral-500 block">{_t("Routing Mode")}</span>
                    <p className="font-semibold text-neutral-900 dark:text-neutral-100 mt-1 capitalize">
                      {assignmentWf.conditions?.mode === 'capacity' ? '⚖️ Capacity / Load-Balanced' : '🔄 Circular Round-Robin'}
                    </p>
                    <span className="text-[11px] text-neutral-400 mt-0.5 block">
                      {assignmentWf.conditions?.mode === 'capacity'
                        ? 'Distributes to rep with lowest open deal count'
                        : 'Equally alternates among active pool'}
                    </span>
                  </div>

                  <div className="p-3 bg-white dark:bg-neutral-950 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-[11px] font-semibold text-neutral-500 block">{_t("Rep Pool Scope")}</span>
                    <p className="font-semibold text-neutral-900 dark:text-neutral-100 mt-1">
                      {agents.length} {_t("Active Sales Reps")}
                    </p>
                    <span className="text-[11px] text-neutral-400 mt-0.5 block">{_t("Roles: Sales Associate, Manager, Admin")}</span>
                  </div>

                  <div className="p-3 bg-white dark:bg-neutral-950 rounded-lg border border-neutral-200 dark:border-neutral-800">
                    <span className="text-[11px] font-semibold text-neutral-500 block">{_t("Execution Statistics")}</span>
                    <p className="font-semibold text-neutral-900 dark:text-neutral-100 mt-1 font-mono">
                      {assignmentWf.execution_count || 0} {_t("leads assigned")}
                    </p>
                    <span className="text-[11px] text-neutral-400 mt-0.5 block">
                      {_t("Last assigned:")} {assignmentWf.last_run_at ? new Date(assignmentWf.last_run_at).toLocaleString() : 'Never'}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-neutral-400">{_t("Assignment workflow rule not configured.")}</p>
              )}
            </CardContent>
          </Card>

          {/* PHASE 3: TRIGGER-BASED EMAILS */}
          <Card className="border border-neutral-200 dark:border-neutral-800 shadow-xs">
            <CardHeader className="pb-3 border-b border-neutral-100 dark:border-neutral-800 flex flex-row items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="h-8 w-8 rounded-md bg-purple-500/10 text-purple-600 dark:text-purple-400 flex items-center justify-center font-bold">
                  <Mail className="h-4.5 w-4.5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-purple-600 dark:text-purple-400 uppercase tracking-wider">{_t("Phase 3")}</span>
                    <CardTitle className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                      {_t("Trigger-Based Automated Email Dispatch")}
                    </CardTitle>
                  </div>
                  <CardDescription className="text-xs text-neutral-500">
                    {_t("Event-driven email sequences: Instant Welcome email upon prospect registration, and Customer Onboarding upon Closed-Won.")}
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="p-4 text-xs space-y-3 bg-neutral-50/40 dark:bg-neutral-900/20">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {triggerEmailWfs.map(wf => (
                  <div key={wf.id} className="p-3.5 bg-white dark:bg-neutral-950 rounded-lg border border-neutral-200 dark:border-neutral-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5">
                        <Sparkles className="h-3.5 w-3.5 text-purple-600" />
                        <span className="font-semibold text-neutral-900 dark:text-neutral-100">{wf.name}</span>
                      </div>
                      <Badge variant="outline" className="text-[10px] font-mono">
                        {_t("Event:")} {wf.trigger_event}
                      </Badge>
                    </div>

                    <p className="text-[11px] text-neutral-500 line-clamp-2">
                      {wf.description}
                    </p>

                    <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-[11px]">
                      <span className="text-neutral-400">
                        {_t("Runs:")} <span className="font-mono text-neutral-700 dark:text-neutral-300 font-semibold">{wf.execution_count}</span>
                      </span>

                      <div className="flex items-center gap-1.5">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(wf)}
                          className="h-6.5 text-[11px] px-2"
                        >
                          {_t("Edit Template")}
                        </Button>
                        <Button
                          size="sm"
                          variant={wf.is_active == 1 ? 'default' : 'outline'}
                          onClick={() => handleToggleActive(wf)}
                          className={`h-6.5 text-[11px] px-2.5 ${wf.is_active == 1 ? 'bg-purple-600 hover:bg-purple-700 text-white' : 'text-neutral-500'}`}
                        >
                          {wf.is_active == 1 ? _t("Active") : _t("Paused")}
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      )}

      {/* TAB 2: AGENT POOL */}
      {activeTab === 'agents' && (
        <Card className="border border-neutral-200 dark:border-neutral-800 shadow-xs">
          <CardHeader className="pb-3 border-b border-neutral-100 dark:border-neutral-800">
            <CardTitle className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              {_t("Active Sales Representative Pool (")}{agents.length})
            </CardTitle>
            <CardDescription className="text-xs text-neutral-500">
              {_t("These representatives are automatically included in Phase 2 lead rotation and load-balanced capacity assignment.")}
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 uppercase tracking-wider font-semibold">
                  <tr>
                    <th className="py-2.5 px-4">{_t("Sales Representative")}</th>
                    <th className="py-2.5 px-4">{_t("System Role")}</th>
                    <th className="py-2.5 px-4">{_t("Email")}</th>
                    <th className="py-2.5 px-4 text-center">{_t("Active Pipeline Deals")}</th>
                    <th className="py-2.5 px-4 text-center">{_t("Status")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                  {agents.map(ag => (
                    <tr key={ag.id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-900/50">
                      <td className="py-2.5 px-4 font-semibold text-neutral-900 dark:text-neutral-100">
                        {ag.first_name} {ag.last_name}
                      </td>
                      <td className="py-2.5 px-4">
                        <Badge variant="outline" className="text-[10px]">
                          {ag.role}
                        </Badge>
                      </td>
                      <td className="py-2.5 px-4 text-neutral-500 font-mono">
                        {ag.email}
                      </td>
                      <td className="py-2.5 px-4 text-center font-mono font-bold">
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-blue-600 dark:text-blue-400">
                          {ag.active_deals || 0} {_t("open deals")}
                        </span>
                      </td>
                      <td className="py-2.5 px-4 text-center">
                        <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 font-medium">
                          <Check className="h-3 w-3" /> {_t("Eligible for Assignment")}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* TAB 3: AUDIT LOGS */}
      {activeTab === 'logs' && (
        <Card className="border border-neutral-200 dark:border-neutral-800 shadow-xs">
          <CardHeader className="pb-3 border-b border-neutral-100 dark:border-neutral-800 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {_t("Automated Execution Audit Trail")}
              </CardTitle>
              <CardDescription className="text-xs text-neutral-500">
                {_t("Immutable ledger of all tasks auto-created, leads routed, and emails dispatched by the engine.")}
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={fetchData}
              className="h-7 text-xs"
            >
              {_t("Refresh Logs")}
            </Button>
          </CardHeader>
          <CardContent className="p-0">
            {logs.length === 0 ? (
              <div className="text-center py-10 text-neutral-400 text-xs">
                {_t("No automated executions recorded yet. Click \"Run Workflows Now\" to trigger inactivity checks.")}
              </div>
            ) : (
              <div className="overflow-x-auto max-h-[500px]">
                <table className="w-full text-xs text-left">
                  <thead className="bg-neutral-50 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 uppercase tracking-wider font-semibold sticky top-0">
                    <tr>
                      <th className="py-2.5 px-4">{_t("Timestamp")}</th>
                      <th className="py-2.5 px-4">{_t("Workflow Rule")}</th>
                      <th className="py-2.5 px-4">{_t("Target Lead")}</th>
                      <th className="py-2.5 px-4">{_t("Action Executed")}</th>
                      <th className="py-2.5 px-4">{_t("Status")}</th>
                      <th className="py-2.5 px-4">{_t("Details")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                    {logs.map(log => (
                      <tr key={log.id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-900/50">
                        <td className="py-2.5 px-4 font-mono text-[11px] text-neutral-500 whitespace-nowrap">
                          {new Date(log.executed_at).toLocaleString()}
                        </td>
                        <td className="py-2.5 px-4 font-semibold text-neutral-900 dark:text-neutral-100">
                          {log.workflow_name || `Workflow #${log.workflow_id}`}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-neutral-800 dark:text-neutral-200">
                          {log.lead_name ? (
                            <span className="text-blue-600 dark:text-blue-400 font-semibold">{log.lead_name}</span>
                          ) : (
                            <span className="text-neutral-400">{_t("Lead #")}{log.lead_id}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-neutral-700 dark:text-neutral-300">
                          {log.action_taken}
                        </td>
                        <td className="py-2.5 px-4">
                          <Badge 
                            variant={log.status === 'Success' ? 'default' : 'outline'}
                            className={`text-[10px] ${log.status === 'Success' ? 'bg-emerald-600 text-white' : 'text-red-600 border-red-300'}`}
                          >
                            {log.status}
                          </Badge>
                        </td>
                        <td className="py-2.5 px-4 text-neutral-500 text-[11px] max-w-xs truncate">
                          {log.details || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* EDIT WORKFLOW MODAL */}
      {editingWorkflow && (
        <Dialog open={!!editingWorkflow} onClose={() => setEditingWorkflow(null)}>
          <form onSubmit={handleSaveWorkflow} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="text-base font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                <Settings className="h-4 w-4 text-amber-500" />
                {_t("Configure:")} {editingWorkflow.name}
              </DialogTitle>
              <DialogDescription className="text-xs text-neutral-500">
                {_t("Adjust trigger thresholds, target actions, and automation behavior for this workflow.")}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-3.5 text-xs">
              <div className="space-y-1">
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                  {_t("Workflow Name")}
                </label>
                <Input
                  value={editForm.name}
                  onChange={e => setEditForm({ ...editForm, name: e.target.value })}
                  required
                  className="h-8.5 text-xs"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                  {_t("Description")}
                </label>
                <Input
                  value={editForm.description}
                  onChange={e => setEditForm({ ...editForm, description: e.target.value })}
                  className="h-8.5 text-xs"
                />
              </div>

              {/* Phase 1 Specific Fields */}
              {editingWorkflow.workflow_type === 'auto_reminder' && (
                <div className="grid grid-cols-2 gap-3 p-3 bg-neutral-50 dark:bg-neutral-900 rounded-lg border border-neutral-200 dark:border-neutral-800">
                  <div className="space-y-1">
                    <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                      {_t("Inactivity Threshold (Days)")}
                    </label>
                    <Input
                      type="number"
                      min="1"
                      max="60"
                      value={editForm.inactivity_days}
                      onChange={e => setEditForm({ ...editForm, inactivity_days: e.target.value })}
                      required
                      className="h-8 text-xs font-mono"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                      {_t("Generated Task Priority")}
                    </label>
                    <select
                      value={editForm.task_priority}
                      onChange={e => setEditForm({ ...editForm, task_priority: e.target.value })}
                      className="w-full h-8 text-xs px-2.5 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100"
                    >
                      <option value="High">{_t("High")}</option>
                      <option value="Medium">{_t("Medium")}</option>
                      <option value="Low">{_t("Low")}</option>
                    </select>
                  </div>
                </div>
              )}

              {/* Phase 2 Specific Fields */}
              {editingWorkflow.workflow_type === 'assignment_rule' && (
                <div className="space-y-1.5 p-3 bg-neutral-50 dark:bg-neutral-900 rounded-lg border border-neutral-200 dark:border-neutral-800">
                  <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                    {_t("Distribution Algorithm")}
                  </label>
                  <select
                    value={editForm.assignment_mode}
                    onChange={e => setEditForm({ ...editForm, assignment_mode: e.target.value })}
                    className="w-full h-8.5 text-xs px-2.5 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100"
                  >
                    <option value="round_robin">{_t("🔄 Circular Round-Robin (Strict equal alternation)")}</option>
                    <option value="capacity">{_t("⚖️ Load-Balanced Capacity (Assigns to rep with fewest open deals)")}</option>
                  </select>
                </div>
              )}

              {/* Phase 3 Specific Fields */}
              {editingWorkflow.workflow_type === 'trigger_email' && (
                <div className="space-y-3 p-3 bg-neutral-50 dark:bg-neutral-900 rounded-lg border border-neutral-200 dark:border-neutral-800">
                  <div className="space-y-1">
                    <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                      {_t("Email Subject")}
                    </label>
                    <Input
                      value={editForm.email_subject}
                      onChange={e => setEditForm({ ...editForm, email_subject: e.target.value })}
                      placeholder={_t("e.g. Welcome to our platform")}
                      required
                      className="h-8 text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="font-semibold text-neutral-700 dark:text-neutral-300 block">
                        {_t("Message Body")}
                      </label>
                      <span className="text-[10px] text-neutral-400 font-mono">
                        {_t("Tokens: &#123;&#123;name&#125;&#125;, &#123;&#123;agent&#125;&#125;, &#123;&#123;value&#125;&#125;")}
                      </span>
                    </div>
                    <textarea
                      rows={5}
                      value={editForm.email_body}
                      onChange={e => setEditForm({ ...editForm, email_body: e.target.value })}
                      className="w-full text-xs p-2.5 rounded-md border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 font-mono"
                    />
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setEditingWorkflow(null)}
                className="h-8 text-xs"
              >
                {_t("Cancel")}
              </Button>
              <Button
                type="submit"
                size="sm"
                className="h-8 px-4 text-xs bg-neutral-900 hover:bg-neutral-800 text-white dark:bg-white dark:text-neutral-900"
              >
                {_t("Save Changes")}
              </Button>
            </DialogFooter>
          </form>
        </Dialog>
      )}
    </div>
  );
}

