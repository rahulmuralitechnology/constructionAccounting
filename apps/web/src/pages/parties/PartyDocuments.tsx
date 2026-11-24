import type { StoredDocument } from '@ledgerworks/domain';
import { getPartyDocumentContent, uploadPartyDocument } from '../../api';
import { AttachmentsSection } from '../attachments/AttachmentsSection';

/** Contracts, tax certificates and bank details kept for a party. */
export function PartyDocuments({
  companyId,
  partyId,
  documents,
  canUpload,
}: {
  companyId: string;
  partyId: string;
  documents: StoredDocument[];
  canUpload: boolean;
}) {
  return (
    <AttachmentsSection
      title="Documents"
      description="Contracts, tax certificates and bank details for this party."
      tableLabel="Party documents"
      documents={documents}
      canUpload={canUpload}
      upload={(upload) => uploadPartyDocument(companyId, partyId, upload)}
      fetchContent={(id) => getPartyDocumentContent(companyId, partyId, id)}
    />
  );
}
