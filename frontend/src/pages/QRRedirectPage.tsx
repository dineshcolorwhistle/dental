import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { workOrderService } from '../services';
import { LoadingState } from '../components/ui';

export function QRRedirectPage() {
  const { token } = useParams<{ token: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) {
      setError(t('errors.invalidQrToken'));
      return;
    }

    let isMounted = true;

    workOrderService
      .getByQrToken(token)
      .then((workOrder) => {
        if (!isMounted) return;
        navigate(`/work-orders/${workOrder.id}`, { replace: true });
      })
      .catch((err) => {
        if (!isMounted) return;
        console.error('Failed to validate QR token', err);
        const errMsg = err?.response?.data?.message || t('errors.qrValidationFailed');
        setError(errMsg);
      });

    return () => {
      isMounted = false;
    };
  }, [token, navigate, t]);

  if (error) {
    return (
      <div className="error-page animate-fade-in">
        <div className="error-page__content">
          <div
            className="error-page__icon"
            style={{
              backgroundColor: 'var(--danger-bg)',
              color: 'var(--danger-text)',
              borderColor: 'var(--danger-border)',
            }}
          >
            <AlertTriangle size={40} />
          </div>
          <h2 className="error-page__title">{t('errors.verificationFailed')}</h2>
          <p className="error-page__message">{error}</p>
          <button type="button" className="btn btn--primary" onClick={() => navigate('/dashboard')}>
            <ArrowLeft size={16} />
            <span>{t('common.backToDashboard')}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="error-page animate-fade-in">
      <div className="error-page__content" style={{ maxWidth: '400px' }}>
        <LoadingState
          variant="spinner"
          label={`${t('errors.validatingQrCode')} — ${t('errors.verifyingAuth')}`}
        />
      </div>
    </div>
  );
}
