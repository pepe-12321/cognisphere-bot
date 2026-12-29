import {
  PRIVACY_EFFECTIVE_DATE,
  PRIVACY_VERSION,
} from '../../lib/constants';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { PrivacyContent } from './PrivacyContent';

interface PrivacyModalProps {
  open: boolean;
  onClose: () => void;
  closeLabel?: string;
}

export function PrivacyModal({ open, onClose, closeLabel = 'Entendido' }: PrivacyModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      size="2xl"
      title="Política de Privacidad"
      description={`Versión ${PRIVACY_VERSION} · Vigente desde el ${PRIVACY_EFFECTIVE_DATE}`}
      footer={
        <Button variant="secondary" onClick={onClose} data-autofocus="true">
          {closeLabel}
        </Button>
      }
    >
      <PrivacyContent />
    </Modal>
  );
}
