import { useState, useEffect, useCallback } from 'react';
import {
  Key,
  Plus,
  Trash2,
  Copy,
  Check,
  X,
  Loader2,
  AlertTriangle,
  Shield,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../context/AuthContext';
import toast from 'react-hot-toast';
import { apiKeyService, type ApiKeyItem } from '../services';
import {
  PageHeader,
  Card,
  StatusBadge,
  EmptyState,
  LoadingState,
  ConfirmModal,
} from '../components';
import { formatDate } from '../utils/dateUtils';

export function ApiKeysPage() {
  const { t, i18n } = useTranslation();
  const { user } = useAuth();
  const canDelete = user?.role === 'OWNER' || user?.role === 'SUPER_ADMIN';

  const [apiKeys, setApiKeys] = useState<ApiKeyItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [keyToDelete, setKeyToDelete] = useState<ApiKeyItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [revealedKeyId, setRevealedKeyId] = useState<string | null>(null);

  const fetchKeys = useCallback(async () => {
    try {
      setLoading(true);
      const data = await apiKeyService.getAll();
      setApiKeys(data);
    } catch {
      toast.error(t('apiKeys.fetchError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    fetchKeys();
  }, [fetchKeys]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) return;
    try {
      setSaving(true);
      const created = await apiKeyService.create({ name: newKeyName.trim() });
      toast.success(t('apiKeys.createSuccess'));
      setApiKeys((prev) => [
        created,
        ...prev.filter((k) => k.id !== created.id && !k.isActive),
        ...prev.filter((k) => k.id !== created.id && k.isActive),
      ]);
      // Re-fetch to get correct active/inactive state
      await fetchKeys();
      setShowCreateModal(false);
      setNewKeyName('');
      // Auto-reveal the new key so the user can copy it
      setRevealedKeyId(created.id);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('apiKeys.createError'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteOpen = (key: ApiKeyItem) => {
    setKeyToDelete(key);
    setShowDeleteModal(true);
  };

  const handleDelete = async () => {
    if (!keyToDelete) return;
    try {
      setDeleting(true);
      await apiKeyService.delete(keyToDelete.id);
      toast.success(t('apiKeys.deleteSuccess'));
      setApiKeys((prev) => prev.filter((k) => k.id !== keyToDelete.id));
      setShowDeleteModal(false);
      setKeyToDelete(null);
    } catch (err: any) {
      toast.error(err?.response?.data?.message || t('apiKeys.deleteError'));
    } finally {
      setDeleting(false);
    }
  };

  const handleCopyKey = async (key: string, id: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopiedKeyId(id);
      toast.success(t('apiKeys.keyCopied'));
      setTimeout(() => setCopiedKeyId(null), 2000);
    } catch {
      toast.error(t('apiKeys.copyError'));
    }
  };

  const maskKey = (key: string) => {
    if (key.length <= 12) return '•'.repeat(key.length);
    return key.slice(0, 8) + '•'.repeat(key.length - 12) + key.slice(-4);
  };

  const activeKey = apiKeys.find((k) => k.isActive);
  const inactiveKeys = apiKeys.filter((k) => !k.isActive);

  return (
    <div className="bento-page animate-fade-in">
      <PageHeader
        title={t('apiKeys.title')}
        subtitle={t('apiKeys.subtitle')}
        icon={<Key size={20} />}
        actions={
          <button
            id="btn-generate-api-key"
            className="btn btn--primary"
            onClick={() => {
              setNewKeyName('');
              setShowCreateModal(true);
            }}
          >
            <Plus size={18} />
            <span>{t('apiKeys.generateKey')}</span>
          </button>
        }
      />

      {/* Info Banner */}
      <Card padding="md">
        <div style={{ display: 'flex', gap: '0.875rem', alignItems: 'flex-start' }}>
          <div
            style={{
              width: '36px',
              height: '36px',
              borderRadius: '10px',
              background: 'var(--primary-light)',
              color: 'var(--primary)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <Shield size={18} />
          </div>
          <div style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            <strong style={{ color: 'var(--text-heading)' }}>{t('apiKeys.infoTitle')}</strong>
            <br />
            {t('apiKeys.infoDescription')}
          </div>
        </div>
      </Card>

      {/* Loading */}
      {loading && <LoadingState variant="spinner" height="220px" />}

      {/* No Keys State */}
      {!loading && apiKeys.length === 0 && (
        <EmptyState
          icon={<Key size={32} />}
          title={t('apiKeys.noKeys')}
          description={t('apiKeys.noKeysDescription')}
          action={
            <button
              className="btn btn--primary"
              onClick={() => {
                setNewKeyName('');
                setShowCreateModal(true);
              }}
            >
              <Plus size={18} />
              <span>{t('apiKeys.generateKey')}</span>
            </button>
          }
        />
      )}

      {/* Active Key Card */}
      {!loading && activeKey && (
        <Card padding="lg">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              marginBottom: '1rem',
              flexWrap: 'wrap',
              gap: '0.75rem',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.875rem' }}>
              <div
                style={{
                  width: '42px',
                  height: '42px',
                  borderRadius: '12px',
                  background: 'linear-gradient(135deg, #10B981, #059669)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Key size={20} style={{ color: '#FFFFFF' }} />
              </div>
              <div>
                <h3 style={{ margin: '0 0 4px 0', fontSize: '1rem', fontWeight: 700, color: 'var(--text-heading)' }}>
                  {activeKey.name}
                </h3>
                <StatusBadge variant="success" dot label={t('common.active')} />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn-action"
                onClick={() => setRevealedKeyId(revealedKeyId === activeKey.id ? null : activeKey.id)}
                title={revealedKeyId === activeKey.id ? t('apiKeys.hideKey') : t('apiKeys.showKey')}
              >
                {revealedKeyId === activeKey.id ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
              <button
                type="button"
                className="btn-action"
                onClick={() => handleCopyKey(activeKey.key, activeKey.id)}
                title={t('apiKeys.copyKey')}
              >
                {copiedKeyId === activeKey.id ? (
                  <Check size={15} style={{ color: 'var(--success)' }} />
                ) : (
                  <Copy size={15} />
                )}
              </button>
              {canDelete && (
                <button
                  type="button"
                  className="btn-action btn-action--danger"
                  onClick={() => handleDeleteOpen(activeKey)}
                  title={t('common.delete')}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </div>

          {/* Key Value */}
          <div
            style={{
              background: 'var(--bg-base)',
              borderRadius: '10px',
              padding: '0.75rem 1rem',
              fontFamily: 'monospace',
              fontSize: '0.8125rem',
              color: 'var(--text-primary)',
              wordBreak: 'break-all',
              border: '1px solid var(--border)',
            }}
          >
            {revealedKeyId === activeKey.id ? activeKey.key : maskKey(activeKey.key)}
          </div>

          {/* Created Date */}
          <p style={{ margin: '0.75rem 0 0', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
            {t('apiKeys.createdOn')}{' '}
            {formatDate(activeKey.createdAt, i18n.language, user?.timezone, {
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
        </Card>
      )}

      {/* Inactive Keys */}
      {!loading && inactiveKeys.length > 0 && (
        <Card title={`${t('apiKeys.previousKeys')} (${inactiveKeys.length})`} padding="md">
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {inactiveKeys.map((k) => (
              <div
                key={k.id}
                style={{
                  background: 'var(--bg-base)',
                  border: '1px solid var(--border)',
                  borderRadius: '12px',
                  padding: '0.875rem 1rem',
                  opacity: 0.78,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '0.75rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <Key size={18} style={{ color: 'var(--text-muted)' }} />
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '0.875rem', color: 'var(--text-heading)', fontWeight: 600 }}>
                        {k.name}
                      </span>
                      <StatusBadge variant="danger" dot={false} label={t('common.inactive')} />
                    </div>
                    <p style={{ margin: '4px 0 0', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                      {t('apiKeys.createdOn')}{' '}
                      {formatDate(k.createdAt, i18n.language, user?.timezone, {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })}
                    </p>
                  </div>
                </div>
                {canDelete && (
                  <button
                    type="button"
                    className="btn-action btn-action--danger"
                    onClick={() => handleDeleteOpen(k)}
                    title={t('common.delete')}
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Create Modal */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => !saving && setShowCreateModal(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div className="modal__header">
              <div>
                <h2 className="modal__title">{t('apiKeys.generateKey')}</h2>
                <p className="modal__subtitle">{t('apiKeys.generateKeySubtitle')}</p>
              </div>
              <button
                type="button"
                className="modal__close"
                onClick={() => !saving && setShowCreateModal(false)}
                aria-label={t('common.close')}
              >
                <X size={18} />
              </button>
            </div>

            <form className="modal__body" onSubmit={handleCreate}>
              <div className="form-group">
                <label className="form-label" htmlFor="input-api-key-name">
                  {t('apiKeys.keyName')} *
                </label>
                <input
                  id="input-api-key-name"
                  type="text"
                  className="form-input"
                  placeholder={t('apiKeys.keyNamePlaceholder')}
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  required
                  maxLength={100}
                  autoFocus
                />
              </div>

              {/* Warning about replacing active key */}
              {activeKey && (
                <div
                  style={{
                    background: 'var(--warning-bg)',
                    border: '1px solid var(--warning-border)',
                    borderRadius: '10px',
                    padding: '0.75rem 1rem',
                    display: 'flex',
                    gap: '0.75rem',
                    alignItems: 'flex-start',
                    marginTop: '0.5rem',
                  }}
                >
                  <AlertTriangle
                    size={18}
                    style={{ color: 'var(--warning-text)', flexShrink: 0, marginTop: '2px' }}
                  />
                  <span style={{ fontSize: '0.8125rem', color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    {t('apiKeys.replaceWarning')}
                  </span>
                </div>
              )}

              <div className="modal__footer">
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => setShowCreateModal(false)}
                  disabled={saving}
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  className="btn btn--primary"
                  disabled={saving || !newKeyName.trim()}
                >
                  {saving ? (
                    <>
                      <Loader2 size={16} className="spinner" />
                      <span>{t('common.creating')}</span>
                    </>
                  ) : (
                    <>
                      <Key size={16} />
                      <span>{t('apiKeys.generateKey')}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={showDeleteModal && !!keyToDelete}
        onClose={() => !deleting && setShowDeleteModal(false)}
        onConfirm={handleDelete}
        title={t('common.delete')}
        message={keyToDelete ? t('apiKeys.deleteConfirm', { name: keyToDelete.name }) : ''}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        variant="danger"
        loading={deleting}
        loadingLabel={t('common.saving')}
      />
    </div>
  );
}
