import { TERMS_EFFECTIVE_DATE, TERMS_VERSION } from '../../lib/constants';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { TermsContent } from './TermsContent';

interface TermsModalProps {
  open: boolean;
  onClose: () => void;
  closeLabel?: string;
}

export function TermsModal({ open, onClose, closeLabel = 'Entendido' }: TermsModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="2xl"
      title="Términos y Condiciones"
      description={`Versión ${TERMS_VERSION} · Vigente desde el ${TERMS_EFFECTIVE_DATE}`}
      footer={
        <Button variant="secondary" onClick={onClose} data-autofocus="true">
          {closeLabel}
        </Button>
      }
    >
      <TermsContent />
    </Modal>
  );
}
