import React, { useState, useEffect } from 'react';
import { 
  Sliders, 
  Plus, 
  Trash2, 
  Edit2, 
  Check, 
  X, 
  Sparkles, 
  Building, 
  Car, 
  Laptop, 
  HelpCircle, 
  Eye, 
  Layers,
  ArrowRight,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Tag
} from 'lucide-react';
import { apiBaseUrl, crmFetch } from '../../../utils/env.js';
import { useCRM } from '../context/CRMContext';
import {
  Card,
  Button,
  Badge,
  Input,
  Dialog,
  DialogHeader,
  DialogTitle,
  DialogFooter
} from '../../../components/ui';
import { useI18n } from '../../../i18n/I18nContext';

const FIELD_TYPES = [
  { value: 'text', label: 'Single Line Text', desc: 'Short strings, names, locations' },
  { value: 'number', label: 'Number / Numeric', desc: 'Integers or decimal values' },
  { value: 'date', label: 'Date Picker', desc: 'Calendar date e.g. target go-live, deadline' },
  { value: 'select', label: 'Dropdown Select', desc: 'Single choice from configured options' },
  { value: 'multiselect', label: 'Multi-Select', desc: 'Multiple tag choices from options list' },
  { value: 'textarea', label: 'Multi-Line Text Area', desc: 'Paragraphs, notes, requirements' },
  { value: 'checkbox', label: 'Checkbox Toggle', desc: 'Yes / No binary boolean flag' },
];

export const CustomFields = () => {
  const { t: _t } = useI18n();
  const { toast } = useCRM();

  const [fields, setFields] = useState([]);
  const [loading, setLoading] = useState(true);

  // Modal State (Create or Edit)
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingFieldId, setEditingFieldId] = useState(null);
  const [formData, setFormData] = useState({
    field_label: '',
    field_key: '',
    field_type: 'text',
    options_str: '',
    placeholder: '',
    is_required: false
  });
  const [saving, setSaving] = useState(false);

  // Fetch defined custom fields
  const fetchFields = () => {
    setLoading(true);
    crmFetch(`${apiBaseUrl}/custom-fields`)
      .then(res => res.json())
      .then(data => {
        if (data.success && data.data) {
          setFields(data.data);
        }
      })
      .catch(err => {
        console.error('Error fetching custom fields:', err);
        toast.error(_t("Network error loading custom fields."));
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchFields();
  }, []);

  // Handle open create modal
  const openCreateModal = () => {
    setEditingFieldId(null);
    setFormData({
      field_label: '',
      field_key: '',
      field_type: 'text',
      options_str: '',
      placeholder: '',
      is_required: false
    });
    setIsModalOpen(true);
  };

  // Handle open edit modal
  const openEditModal = (field) => {
    setEditingFieldId(field.id);
    setFormData({
      field_label: field.field_label,
      field_key: field.field_key,
      field_type: field.field_type,
      options_str: field.options ? field.options.join(', ') : '',
      placeholder: field.placeholder || '',
      is_required: !!field.is_required
    });
    setIsModalOpen(true);
  };

  // Auto-generate key from label
  const handleLabelChange = (val) => {
    const slug = val.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    setFormData(prev => ({
      ...prev,
      field_label: val,
      field_key: editingFieldId ? prev.field_key : slug
    }));
  };

  // Submit Field (Create or Update)
  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.field_label.trim()) {
      toast.warning(_t("Please provide a field label."));
      return;
    }

    setSaving(true);
    const payload = {
      id: editingFieldId,
      field_label: formData.field_label.trim(),
      field_key: formData.field_key.trim(),
      field_type: formData.field_type,
      options: formData.options_str.split(',').map(s => s.trim()).filter(Boolean),
      placeholder: formData.placeholder.trim() || null,
      is_required: formData.is_required ? 1 : 0
    };

    try {
      const method = editingFieldId ? 'PUT' : 'POST';
      const res = await crmFetch(`${apiBaseUrl}/custom-fields`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();

      if (data.success) {
        toast.success(editingFieldId ? 'Custom field updated!' : 'Custom field defined successfully!');
        setIsModalOpen(false);
        fetchFields();
      } else {
        toast.error(data.error || 'Failed to save custom field.');
      }
    } catch {
      toast.error(_t("Network error saving custom field."));
    } finally {
      setSaving(false);
    }
  };

  // Delete Custom Field
  const handleDelete = async (id, label) => {
    if (!window.confirm(`Are you sure you want to delete custom field "${label}"? Existing leads with this attribute will retain data in raw storage.`)) {
      return;
    }

    try {
      const res = await crmFetch(`${apiBaseUrl}/custom-fields?id=${id}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (data.success) {
        toast.success(`Removed field "${label}".`);
        fetchFields();
      } else {
        toast.error(data.error || 'Failed to delete field.');
      }
    } catch {
      toast.error(_t("Network error deleting field."));
    }
  };

  // Load Preset Template
  const handleLoadPreset = async (presetKey) => {
    if (!window.confirm(`Load pre-built custom fields for "${presetKey.replace('_', ' ').toUpperCase()}"? This will add standard industry fields to your workspace schema.`)) {
      return;
    }

    try {
      const res = await crmFetch(`${apiBaseUrl}/custom-fields?action=load_preset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preset: presetKey })
      });
      const data = await res.json();
      if (data.success) {
        toast.success(data.message || `Loaded preset fields!`);
        fetchFields();
      } else {
        toast.error(data.error || 'Failed to load preset.');
      }
    } catch {
      toast.error(_t("Network error loading preset."));
    }
  };

  return (
    <div className="w-full space-y-6 pb-12">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-neutral-900">{_t("Custom Fields & Schema Manager")}</h1>
            <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-neutral-100 text-neutral-700 border border-neutral-200">
              {_t("Tenant Schema")}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-neutral-500 mt-1">
            {_t("Define tenant-specific lead attributes with full type enforcement and dynamic form rendering")}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button onClick={openCreateModal} className="gap-1.5 h-9 text-xs shadow-xs">
            <Plus className="h-4 w-4" />
            <span>{_t("Add Custom Field")}</span>
          </Button>
        </div>
      </div>

      {/* Preset Industry Templates Bar */}
      <Card className="p-4 bg-neutral-50/70 border border-neutral-200/80 shadow-2xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div>
            <span className="font-bold text-neutral-800 flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-amber-500" />
              <span>{_t("Quick Industry Attribute Packs")}</span>
            </span>
            <p className="text-[11px] text-neutral-500 mt-0.5">
              {_t("One-click standard attribute sets tailored for your vertical market")}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleLoadPreset('real_estate')}
              className="gap-1.5 h-8 text-xs bg-white text-neutral-700 hover:text-neutral-900 shadow-2xs"
            >
              <Building className="h-3.5 w-3.5 text-sky-600" />
              <span>{_t("Real Estate Pack")}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleLoadPreset('automobile')}
              className="gap-1.5 h-8 text-xs bg-white text-neutral-700 hover:text-neutral-900 shadow-2xs"
            >
              <Car className="h-3.5 w-3.5 text-rose-600" />
              <span>{_t("Automobile Pack")}</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleLoadPreset('saas')}
              className="gap-1.5 h-8 text-xs bg-white text-neutral-700 hover:text-neutral-900 shadow-2xs"
            >
              <Laptop className="h-3.5 w-3.5 text-purple-600" />
              <span>{_t("SaaS / B2B Pack")}</span>
            </Button>
          </div>
        </div>
      </Card>

      {/* Custom Fields Table */}
      <Card className="overflow-hidden border border-neutral-200/80 shadow-xs bg-white">
        <div className="p-4 border-b border-neutral-100 flex items-center justify-between">
          <div className="text-xs font-bold text-neutral-800 uppercase tracking-wider">
            {_t("Active Custom Fields (")}{fields.length})
          </div>
          <span className="text-[11px] text-neutral-400">
            {_t("Rendered dynamically inside the Lead Form Resolver")}
          </span>
        </div>

        {loading ? (
          <div className="p-12 text-center text-xs text-neutral-500">
            <RefreshCw className="h-6 w-6 animate-spin mx-auto text-neutral-400 mb-2" />
            {_t("Loading custom field definitions...")}
          </div>
        ) : fields.length === 0 ? (
          <div className="p-12 text-center">
            <Sliders className="h-10 w-10 text-neutral-300 mx-auto mb-2" />
            <h3 className="text-sm font-bold text-neutral-800">{_t("No Custom Fields Defined")}</h3>
            <p className="text-xs text-neutral-500 mt-1 max-w-sm mx-auto">
              {_t("Add attributes like \"Property Type\", \"Contract Timeline\", or \"VIN Number\" to customize your CRM intake forms.")}
            </p>
            <div className="pt-4">
              <Button size="sm" onClick={openCreateModal} className="text-xs gap-1.5">
                <Plus className="h-3.5 w-3.5" />
                <span>{_t("Create First Field")}</span>
              </Button>
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="bg-neutral-50 text-neutral-600 font-semibold border-b border-neutral-200">
                <tr>
                  <th className="p-3 w-10 text-center">#</th>
                  <th className="p-3">{_t("Field Label")}</th>
                  <th className="p-3">{_t("Database Key")}</th>
                  <th className="p-3">{_t("Data Type")}</th>
                  <th className="p-3">{_t("Configured Options")}</th>
                  <th className="p-3 text-center">{_t("Required")}</th>
                  <th className="p-3 text-right">{_t("Actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100">
                {fields.map((f, idx) => (
                  <tr key={f.id} className="hover:bg-neutral-50/70 transition-colors">
                    <td className="p-3 text-center text-neutral-400 font-mono">{idx + 1}</td>
                    <td className="p-3">
                      <div className="font-semibold text-neutral-900">{f.field_label}</div>
                      {f.placeholder && (
                        <div className="text-[11px] text-neutral-400 truncate max-w-xs">{f.placeholder}</div>
                      )}
                    </td>
                    <td className="p-3 font-mono text-[11px] text-neutral-600">
                      <code>{f.field_key}</code>
                    </td>
                    <td className="p-3">
                      <Badge variant="outline" className="text-[10px] uppercase font-mono py-0">
                        {f.field_type}
                      </Badge>
                    </td>
                    <td className="p-3">
                      {f.options && f.options.length > 0 ? (
                        <div className="flex flex-wrap gap-1 max-w-sm">
                          {f.options.slice(0, 3).map((opt, i) => (
                            <span key={i} className="px-1.5 py-0.5 bg-neutral-100 text-neutral-700 rounded text-[10px]">
                              {opt}
                            </span>
                          ))}
                          {f.options.length > 3 && (
                            <span className="text-[10px] text-neutral-400 font-semibold">
                              +{f.options.length - 3} {_t("more")}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-neutral-400 italic">{_t("None")}</span>
                      )}
                    </td>
                    <td className="p-3 text-center">
                      {f.is_required ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-600">
                          <Check className="h-3 w-3" /> {_t("Yes")}
                        </span>
                      ) : (
                        <span className="text-[11px] text-neutral-400">{_t("Optional")}</span>
                      )}
                    </td>
                    <td className="p-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openEditModal(f)}
                          className="h-7 w-7 p-0 text-neutral-500 hover:text-neutral-900"
                        >
                          <Edit2 className="h-3.5 w-3.5" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleDelete(f.id, f.field_label)}
                          className="h-7 w-7 p-0 text-neutral-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* CREATE / EDIT CUSTOM FIELD MODAL */}
      {isModalOpen && (
        <Dialog open={isModalOpen} onOpenChange={() => setIsModalOpen(false)}>
          <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs">
            <div className="bg-white rounded-xl shadow-2xl border border-neutral-200 w-full max-w-lg overflow-hidden animate-in fade-in zoom-in-95 duration-150 flex flex-col max-h-[92vh]">
              {/* Modal Header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-neutral-100 bg-neutral-50/70">
                <div className="flex items-center gap-2.5">
                  <div className="p-2 bg-neutral-900 text-white rounded-lg shadow-xs">
                    <Sliders className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-neutral-900">
                      {editingFieldId ? _t("Edit Custom Field") : _t("Define New Custom Field")}
                    </h2>
                    <p className="text-xs text-neutral-500">{_t("Configure label, validation, and data type")}</p>
                  </div>
                </div>
                <button
                  onClick={() => setIsModalOpen(false)}
                  className="text-neutral-400 hover:text-neutral-700 p-1.5 rounded-md transition-colors cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Form Body */}
              <form onSubmit={handleSubmit} className="flex-1 flex flex-col overflow-hidden">
                <div className="p-6 space-y-4 overflow-y-auto flex-1 text-xs">
                  {/* Field Label */}
                  <div>
                    <label className="block text-xs font-semibold text-neutral-800 mb-1">
                      {_t("Field Label")} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      className="w-full h-9 px-3 bg-white border border-neutral-200 rounded-md text-xs font-medium focus:ring-1 focus:ring-neutral-900"
                      placeholder={_t("e.g. Property Type, Vehicle Model, Annual Turnover")}
                      value={formData.field_label}
                      onChange={(e) => handleLabelChange(e.target.value)}
                      required
                    />
                  </div>

                  {/* Field Key */}
                  <div>
                    <label className="block text-xs font-semibold text-neutral-800 mb-1">
                      {_t("Database Attribute Key")}
                    </label>
                    <input
                      type="text"
                      className="w-full h-9 px-3 bg-neutral-50 border border-neutral-200 rounded-md text-xs font-mono text-neutral-700"
                      placeholder="property_type"
                      value={formData.field_key}
                      onChange={(e) => setFormData({ ...formData, field_key: e.target.value })}
                      disabled={!!editingFieldId}
                    />
                    <div className="text-[11px] text-neutral-400 mt-1">
                      {_t("Used internally in the JSON schema. Unique lowercase alphanumeric identifier.")}
                    </div>
                  </div>

                  {/* Field Type Selector */}
                  <div>
                    <label className="block text-xs font-semibold text-neutral-800 mb-1">
                      {_t("Data Type")}
                    </label>
                    <select
                      className="w-full h-9 px-3 bg-white border border-neutral-200 rounded-md text-xs font-medium focus:ring-1 focus:ring-neutral-900"
                      value={formData.field_type}
                      onChange={(e) => setFormData({ ...formData, field_type: e.target.value })}
                    >
                      {FIELD_TYPES.map(ft => (
                        <option key={ft.value} value={ft.value}>
                          {ft.label} — ({ft.desc})
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Options (for select and multiselect) */}
                  {['select', 'multiselect'].includes(formData.field_type) && (
                    <div className="p-3 bg-neutral-50 rounded-lg border border-neutral-200 space-y-1.5">
                      <label className="block text-xs font-bold text-neutral-800">
                        {_t("Dropdown Choice Options")} <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        className="w-full h-9 px-3 bg-white border border-neutral-200 rounded-md text-xs"
                        placeholder={_t("e.g. Commercial, Residential, Industrial, Retail (comma separated)")}
                        value={formData.options_str}
                        onChange={(e) => setFormData({ ...formData, options_str: e.target.value })}
                      />
                      <div className="text-[11px] text-neutral-500">
                        {_t("Enter options separated by commas. Each will appear as a selectable dropdown choice.")}
                      </div>
                    </div>
                  )}

                  {/* Placeholder */}
                  <div>
                    <label className="block text-xs font-semibold text-neutral-800 mb-1">
                      {_t("Placeholder / Helper Text")}
                    </label>
                    <input
                      type="text"
                      className="w-full h-9 px-3 bg-white border border-neutral-200 rounded-md text-xs focus:ring-1 focus:ring-neutral-900"
                      placeholder={_t("e.g. Select the property type from the list")}
                      value={formData.placeholder}
                      onChange={(e) => setFormData({ ...formData, placeholder: e.target.value })}
                    />
                  </div>

                  {/* Is Required Checkbox */}
                  <div className="flex items-center gap-2 pt-1">
                    <input
                      type="checkbox"
                      id="isReq"
                      checked={formData.is_required}
                      onChange={(e) => setFormData({ ...formData, is_required: e.target.checked })}
                      className="h-4 w-4 rounded border-neutral-300 text-neutral-900 focus:ring-neutral-900"
                    />
                    <label htmlFor="isReq" className="text-xs font-semibold text-neutral-800 cursor-pointer">
                      {_t("Mandatory Field (Require agents to fill when creating or editing a lead)")}
                    </label>
                  </div>
                </div>

                {/* Modal Footer */}
                <div className="flex items-center justify-between px-6 py-3 border-t border-neutral-100 bg-neutral-50/70">
                  <Button variant="outline" size="sm" type="button" onClick={() => setIsModalOpen(false)}>
                    {_t("Cancel")}
                  </Button>
                  <Button size="sm" type="submit" disabled={saving} className="gap-1.5 text-xs bg-neutral-900 text-white">
                    <span>{saving ? _t("Saving Field...") : (editingFieldId ? 'Update Field' : 'Save Field')}</span>
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </Dialog>
      )}
    </div>
  );
};

export default CustomFields;

