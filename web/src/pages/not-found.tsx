import { useDocumentTitle } from "../lib/use-document-title";
import { PageFrame } from "../ui/page-frame";
import { PillLink } from "../ui/pill";
import { EmptyState } from "../ui/states";

export function NotFoundPage() {
  useDocumentTitle("Not found · Covered");
  return (
    <PageFrame>
      <div className="page-narrow">
        <EmptyState level={1} title="Nothing here" action={<PillLink href="/">Go to the start</PillLink>}>
          This address doesn't match a page. Board links look like /board/ followed by a call-out id.
        </EmptyState>
      </div>
    </PageFrame>
  );
}
