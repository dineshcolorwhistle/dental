import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { MessageSquare, Plus, Save, X, Trash2, Edit2, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import {
  whatsappTemplateService,
  WhatsAppTemplate,
  WhatsAppTemplateStatus,
} from '../services/whatsapp-template.service';
import {
  PageHeader,
  Card,
  StatusBadge,
  LoadingState,
  ConfirmModal,
} from '../components';

const ALLOWED_PLACEHOLDERS = [
  'doctor_name',
  'workorder_number',
  'folio_number',
  'boxnumber',
  'verification_link',
];

export function WhatsAppTemplatesPage() {
  const { t } = useTranslation();
  const [templates, setTemplates] = useState<WhatsAppTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [templateToDelete, setTemplateToDelete] = useState<WhatsAppTemplate | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Form & View State
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [status, setStatus] = useState<WhatsAppTemplateStatus>('ACTIVE');
  const [message, setMessage] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    fetchTemplates();
  }, []);

  const fetchTemplates = async () => {
    setLoading(true);
    try {
      const data = await whatsappTemplateService.getAll();
      const templateList = Array.isArray(data) ? data : [];
      setTemplates(templateList);
      if (templateList.length > 0) {
        selectForEdit(templateList[0]);
      } else {
        startCreateNew();
      }
    } catch (err) {
      console.error(err);
      toast.error(t('whatsappTemplates.loadError', { defaultValue: 'Failed to load WhatsApp templates' }));
    } finally {
      setLoading(false);
    }
  };

  const selectForEdit = (tpl: WhatsAppTemplate) => {
    setSelectedTemplateId(tpl.id);
    setName(tpl.name);
    setStatus(tpl.status);
    setMessage(tpl.message);
  };

  const startCreateNew = () => {
    setSelectedTemplateId(null);
    setName('');
    setStatus('ACTIVE');
    setMessage('');
    if (textareaRef.current) {
      textareaRef.current.focus();
    }
  };

  const handleInsertPlaceholder = (ph: string) => {
    const token = `{${ph}}`;
    if (!textareaRef.current) {
      setMessage((prev) => prev + token);
      return;
    }
    const start = textareaRef.current.selectionStart;
    const end = textareaRef.current.selectionEnd;
    const newText = message.substring(0, start) + token + message.substring(end);
    setMessage(newText);

    setTimeout(() => {
      if (textareaRef.current) {
        textareaRef.current.focus();
        textareaRef.current.setSelectionRange(start + token.length, start + token.length);
      }
    }, 50);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !message.trim()) {
      toast.error(t('validation.required', { defaultValue: 'Please fill in all required fields' }));
      return;
    }

    setSaving(true);
    try {
      if (selectedTemplateId) {
        const updated = await whatsappTemplateService.update(selectedTemplateId, {
          name,
          status,
          message,
          placeholders: ALLOWED_PLACEHOLDERS,
        });

        toast.success(
          t('whatsappTemplates.saveSuccess', { defaultValue: 'WhatsApp template updated successfully!' })
        );
        setTemplates((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        selectForEdit(updated);
      } else {
        const created = await whatsappTemplateService.create({
          name,
          status,
          message,
          placeholders: ALLOWED_PLACEHOLDERS,
        });

        toast.success(
          t('whatsappTemplates.createSuccess', { defaultValue: 'WhatsApp template created successfully!' })
        );
        setTemplates((prev) => [...prev, created]);
        selectForEdit(created);
      }
    } catch (err: any) {
      console.error(err);
      toast.error(
        err?.response?.data?.message ||
          t('whatsappTemplates.saveError', { defaultValue: 'Failed to save WhatsApp template' })
      );
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = (tpl: WhatsAppTemplate, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setTemplateToDelete(tpl);
    setDeleteModalOpen(true);
  };

  const handleDelete = async () => {
    if (!templateToDelete) return;

    setDeleting(true);
    try {
      await whatsappTemplateService.delete(templateToDelete.id);
      toast.success(
        t('whatsappTemplates.deleteSuccess', { defaultValue: 'WhatsApp template deleted successfully' })
      );
      const remaining = templates.filter((item) => item.id !== templateToDelete.id);
      setTemplates(remaining);
      if (selectedTemplateId === templateToDelete.id) {
        if (remaining.length > 0) {
          selectForEdit(remaining[0]);
        } else {
          startCreateNew();
        }
      }
      setDeleteModalOpen(false);
      setTemplateToDelete(null);
    } catch (err: any) {
      console.error(err);
      toast.error(err?.response?.data?.message || t('common.error', { defaultValue: 'Action failed' }));
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="bento-page animate-fade-in">
        <LoadingState variant="spinner" height="320px" label={t('common.loading')} />
      </div>
    );
  }

  return (
    <div className="bento-page animate-fade-in" style={{ maxWidth: '1240px', margin: '0 auto' }}>
      <PageHeader
        title={t('whatsappTemplates.title')}
        subtitle={t('whatsappTemplates.subtitle')}
        icon={<MessageSquare size={20} style={{ color: 'var(--success)' }} />}
        actions={
          <button type="button" className="btn btn--primary" onClick={startCreateNew}>
            <Plus size={18} />
            <span>{t('whatsappTemplates.createTemplate', { defaultValue: 'Create New Template' })}</span>
          </button>
        }
      />

      {/* Main Split Grid */}
      <div className={templates.length > 0 ? 'wa-templates-layout' : 'wa-templates-layout--single'}>
        {/* Sidebar Template List */}
        {templates.length > 0 && (
          <Card title={`${t('whatsappTemplates.title')} (${templates.length})`} padding="sm">
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {templates.map((tpl) => {
                const isSelected = selectedTemplateId === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    onClick={() => selectForEdit(tpl)}
                    style={{
                      padding: '12px',
                      borderRadius: '12px',
                      cursor: 'pointer',
                      backgroundColor: isSelected ? 'var(--primary-light)' : 'var(--bg-base)',
                      border: isSelected ? '1px solid var(--primary)' : '1px solid var(--border)',
                      transition: 'all var(--transition-fast)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '6px',
                        marginBottom: '6px',
                      }}
                    >
                      <span
                        style={{
                          fontWeight: 600,
                          fontSize: '0.875rem',
                          color: isSelected ? 'var(--primary)' : 'var(--text-heading)',
                          flex: 1,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {tpl.name}
                      </span>
                      <StatusBadge
                        variant={tpl.status === 'ACTIVE' ? 'success' : 'danger'}
                        dot={false}
                        label={t(`whatsappTemplates.${tpl.status === 'ACTIVE' ? 'active' : 'inactive'}`)}
                      />
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <span
                        style={{
                          fontSize: '0.75rem',
                          color: 'var(--text-secondary)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          flex: 1,
                        }}
                      >
                        {tpl.message}
                      </span>
                      <button
                        type="button"
                        className="btn-action btn-action--danger"
                        onClick={(e) => confirmDelete(tpl, e)}
                        disabled={deleting && templateToDelete?.id === tpl.id}
                        title={t('common.delete')}
                        style={{ width: '28px', height: '28px', padding: 0 }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        )}

        {/* Edit / Create Form Card */}
        <Card
          title={selectedTemplateId ? t('whatsappTemplates.editTemplate') : t('whatsappTemplates.createTemplate')}
          icon={selectedTemplateId ? <Edit2 size={18} /> : <Plus size={18} />}
          headerActions={
            selectedTemplateId ? (
              <button type="button" className="btn btn--outline btn--sm" onClick={startCreateNew}>
                <Plus size={14} />
                <span>{t('whatsappTemplates.createTemplate')}</span>
              </button>
            ) : undefined
          }
          padding="lg"
        >
          <form onSubmit={handleSave}>
            <div className="wa-form-top-row">
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">
                  {t('whatsappTemplates.templateName')} <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <input
                  type="text"
                  className="form-input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. External Verification Reminder"
                  required
                />
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label className="form-label">
                  {t('whatsappTemplates.status')} <span style={{ color: 'var(--danger)' }}>*</span>
                </label>
                <select
                  className="form-input"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as WhatsAppTemplateStatus)}
                >
                  <option value="ACTIVE">{t('whatsappTemplates.active')}</option>
                  <option value="INACTIVE">{t('whatsappTemplates.inactive')}</option>
                </select>
              </div>
            </div>

            <div className="form-group" style={{ marginBottom: '1rem' }}>
              <label className="form-label">
                {t('whatsappTemplates.message')} <span style={{ color: 'var(--danger)' }}>*</span>
              </label>
              <textarea
                ref={textareaRef}
                className="form-input"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={6}
                required
                placeholder="Hello {doctor_name}, work order #{workorder_number} (Folio: {folio_number}, Box: {boxnumber}) requires verification..."
                style={{ lineHeight: '1.5', resize: 'vertical' }}
              />
            </div>

            {/* Placeholders Toolbar */}
            <div
              style={{
                marginBottom: '1.5rem',
                backgroundColor: 'var(--bg-base)',
                padding: '0.875rem 1rem',
                borderRadius: '12px',
                border: '1px solid var(--border)',
              }}
            >
              <div style={{ fontSize: '0.75rem', color: 'var(--text-secondary)', marginBottom: '8px', fontWeight: 600 }}>
                {t('whatsappTemplates.placeholdersLabel')}{' '}
                <span style={{ fontWeight: 400, fontStyle: 'italic' }}>
                  ({t('whatsappTemplates.insertPlaceholderHint')})
                </span>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                {ALLOWED_PLACEHOLDERS.map((ph) => (
                  <button
                    key={ph}
                    type="button"
                    onClick={() => handleInsertPlaceholder(ph)}
                    className="btn btn--outline btn--sm"
                    style={{
                      fontFamily: 'monospace',
                      fontSize: '0.75rem',
                      color: 'var(--primary)',
                      padding: '4px 10px',
                      height: '28px',
                    }}
                  >
                    {`{${ph}}`}
                  </button>
                ))}
              </div>
            </div>

            {/* Form Actions */}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.75rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn--secondary"
                onClick={() => {
                  if (templates.length > 0 && selectedTemplateId) {
                    const current = templates.find((item) => item.id === selectedTemplateId);
                    if (current) selectForEdit(current);
                  } else {
                    startCreateNew();
                  }
                }}
              >
                <X size={16} />
                <span>{t('whatsappTemplates.cancel')}</span>
              </button>

              <button type="submit" className="btn btn--primary" disabled={saving}>
                {saving ? <Loader2 size={16} className="spinner" /> : <Save size={16} />}
                <span>
                  {selectedTemplateId
                    ? t('whatsappTemplates.updateTemplate')
                    : t('whatsappTemplates.createTemplate')}
                </span>
              </button>
            </div>
          </form>
        </Card>
      </div>

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={deleteModalOpen && !!templateToDelete}
        onClose={() => !deleting && setDeleteModalOpen(false)}
        onConfirm={handleDelete}
        title={t('whatsappTemplates.deleteConfirm', { defaultValue: 'Delete Template' })}
        message={
          templateToDelete
            ? t('whatsappTemplates.deleteConfirmText', {
                name: templateToDelete.name,
                defaultValue: `Are you sure you want to delete template "${templateToDelete.name}"? This action cannot be undone.`,
              })
            : ''
        }
        confirmLabel={t('common.delete', { defaultValue: 'Delete' })}
        cancelLabel={t('common.cancel', { defaultValue: 'Cancel' })}
        variant="danger"
        loading={deleting}
        loadingLabel={t('common.deleting', { defaultValue: 'Deleting...' })}
      />
    </div>
  );
}
