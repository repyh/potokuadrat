import { Skeleton } from "@/components/ui";
import {
  AdminHeaderSkeleton,
  AdminTableSkeleton,
} from "@/features/admin/loading-skeletons";

const NAV_WIDTHS = ["8.2rem", "3.4rem", "4.8rem"];

export default function SettingsUsersLoading() {
  return (
    <section
      className="admin-page"
      aria-busy="true"
      aria-label="Loading users and roles"
    >
      <AdminHeaderSkeleton
        titleWidth="13rem"
        count
        ledeWidth="30rem"
        actions={["8.2rem"]}
      />

      <div className="ui-tablist" aria-hidden="true">
        {NAV_WIDTHS.map((width) => (
          <span key={width} className="ui-tab">
            <span className="ui-skeleton-bar" style={{ width, height: "13px" }} />
          </span>
        ))}
      </div>

      <AdminTableSkeleton
        label="Loading team members"
        rows={3}
        columns={[
          { header: "User", primary: "cover" },
          { header: "Role", barWidth: "6rem" },
          { header: "Status", barWidth: "4.5rem" },
          { header: "Last active", barWidth: "5rem" },
          { header: "Actions", barWidth: "10rem", end: true },
        ]}
      />

      <section className="ui-panel" aria-hidden="true">
        <header className="ui-panel-header">
          <div style={{ width: "10rem" }}>
            <Skeleton lines={1} height="12px" />
          </div>
        </header>
        <div className="ui-panel-body">
          <Skeleton lines={2} height="14px" />
        </div>
      </section>
    </section>
  );
}
