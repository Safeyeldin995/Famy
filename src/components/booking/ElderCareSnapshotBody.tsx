import { useTranslation } from "react-i18next";
import {
  buildElderCareSnapshotDisplayRows,
  type ElderCareSnapshotDisplayInput,
  type ElderCareSnapshotDisplayRow,
} from "@/lib/booking/elderCareSnapshotDisplay";

function SnapshotRow({ row }: { row: ElderCareSnapshotDisplayRow }) {
  switch (row.type) {
    case "title":
      return <p className="font-semibold">{row.text}</p>;
    case "message":
      return <p className="text-muted-foreground">{row.text}</p>;
    case "inline":
      return <p>{row.text}</p>;
    case "pair":
      return (
        <p>
          <span className="text-muted-foreground">{row.label}:</span> {row.value}
        </p>
      );
  }
}

export function ElderCareSnapshotBody({
  className,
  elderBlockClassName,
  input,
}: {
  className?: string;
  elderBlockClassName?: string;
  input: ElderCareSnapshotDisplayInput;
}) {
  const { t, i18n } = useTranslation();
  const rows = buildElderCareSnapshotDisplayRows(input, {
    t,
    language: i18n.language,
  });
  if (!rows.length) return null;

  const elderKeys = new Set([
    "nameAge",
    "mobility",
    "conditions",
    "medications",
    "allergies",
    "medicalNotes",
    "doctor",
    "emergency",
    "pending",
  ]);
  const elderRows = rows.filter((r) => elderKeys.has(r.key));
  const restRows = rows.filter((r) => !elderKeys.has(r.key));

  return (
    <div className={className}>
      {elderRows.length ? (
        <div className={elderBlockClassName ?? "space-y-0.5 border-t border-border/60 pt-2"}>
          {elderRows.map((row) => (
            <SnapshotRow key={row.key} row={row} />
          ))}
        </div>
      ) : null}
      {restRows.map((row) => (
        <SnapshotRow key={row.key} row={row} />
      ))}
    </div>
  );
}
