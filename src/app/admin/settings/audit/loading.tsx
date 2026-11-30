import { Skeleton } from "@/components/ui";
import {
  AdminHeaderSkeleton,
  AdminTableSkeleton,
} from "@/features/admin/loading-skeletons";

import "@/features/admin/audit-log.css";

const NAV_WIDTHS = ["8.2rem", "3.4rem", "4.8rem"];
const CHIP_WIDTHS = ["2.6rem", "4.4rem", "5.8rem", "3.6rem"];

export default function SettingsAuditLoading() {
  return (
    <section
      className="admin-page"
      aria-busy="true"
      aria-label="Loading audit log"
    >
      <AdminHeaderSkeleton
        titleWidth="10rem"
        ledeWidth="30rem"
        actions={["7.6rem"]}
      />

      <div className="audit-settings-subnav" aria-hidden="true">
        {NAV_WIDTHS.map((width) => (
          <span key={width} className="audit-settings-subnav-link">
            <span className="ui-skeleton-bar" style={{ width, height: "13px" }} />
          </span>
        ))}
      </div>

      <div className="audit-toolbar" aria-hidden="true">
        <div className="audit-toolbar-chips">
          {CHIP_WIDTHS.map((width) => (
            <span key={width} className="audit-chip">
              <span className="ui-skeleton-bar" style={{ width, height: "12px" }} />
            </span>
          ))}
        </div>
        <div className="audit-toolbar-controls">
          <div style={{ width: "9.5rem" }}>
            <Skeleton lines={1} height="36px" />
          </div>
        </div>
      </div>

      <div className="audit-skeleton-split">
        <AdminTableSkeleton
          label="Loading audit events"
          rows={5}
          columns={[
            { header: "Time", barWidth: "6.5rem" },
            { header: "Actor", barWidth: "9rem" },
            { header: "Action", barWidth: "10rem" },
            { header: "Target", barWidth: "7.5rem" },
          ]}
        />

        <div className="audit-skeleton-inspector" aria-hidden="true">
          <div style={{ width: "7rem" }}>
            <Skeleton lines={1} height="12px" />
          </div>
          <div style={{ width: "14rem" }}>
            <Skeleton lines={1} height="24px" />
          </div>
          <Skeleton lines={4} height="14px" />
          <div style={{ width: "7.5rem" }}>
            <Skeleton lines={1} height="34px" />
          </div>
        </div>
      </div>
    </section>
  );
}
