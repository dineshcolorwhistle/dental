import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export interface PaginationProps {
  currentPage: number; // 0-indexed
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}

export function Pagination({ currentPage, totalItems, pageSize, onPageChange }: PaginationProps) {
  const totalPages = Math.ceil(totalItems / pageSize);
  const { t } = useTranslation();

  if (totalItems === 0) return null;

  const startItem = currentPage * pageSize + 1;
  const endItem = Math.min((currentPage + 1) * pageSize, totalItems);

  const getPageNumbers = () => {
    const pages: (number | string)[] = [];
    const maxVisible = 5;

    if (totalPages <= maxVisible) {
      for (let i = 0; i < totalPages; i++) {
        pages.push(i);
      }
    } else {
      pages.push(0);

      let start = Math.max(1, currentPage - 1);
      let end = Math.min(totalPages - 2, currentPage + 1);

      if (currentPage <= 2) {
        end = 3;
      } else if (currentPage >= totalPages - 3) {
        start = totalPages - 4;
      }

      if (start > 1) {
        pages.push('ellipsis-left');
      }

      for (let i = start; i <= end; i++) {
        pages.push(i);
      }

      if (end < totalPages - 2) {
        pages.push('ellipsis-right');
      }

      pages.push(totalPages - 1);
    }

    return pages;
  };

  return (
    <div className="data-pagination ui-pagination">
      <div className="ui-pagination__info">
        {t('pagination.showing')} <strong>{startItem}</strong> {t('pagination.to')}{' '}
        <strong>{endItem}</strong> {t('pagination.of')} <strong>{totalItems}</strong>{' '}
        {t('pagination.entries')}
      </div>

      <div className="ui-pagination__controls">
        <button
          type="button"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage === 0}
          className="pagination-btn ui-pagination__nav"
          aria-label={t('common.previous', { defaultValue: 'Previous' })}
        >
          <ChevronLeft size={16} />
        </button>

        {getPageNumbers().map((page, index) => {
          if (typeof page === 'string') {
            return (
              <span key={`ellipsis-${index}`} className="ui-pagination__ellipsis">
                &bull;&bull;&bull;
              </span>
            );
          }

          const isActive = currentPage === page;

          return (
            <button
              key={page}
              type="button"
              onClick={() => onPageChange(page)}
              className={`pagination-num-btn ui-pagination__num ${isActive ? 'active' : ''}`}
              aria-current={isActive ? 'page' : undefined}
            >
              {page + 1}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage === totalPages - 1}
          className="pagination-btn ui-pagination__nav"
          aria-label={t('common.next', { defaultValue: 'Next' })}
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}
