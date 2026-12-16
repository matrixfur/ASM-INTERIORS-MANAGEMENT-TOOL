import { useQuery } from "@tanstack/react-query";
import { Activity } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatDateTime } from "@/lib/utils";
import { listActivityLogs } from "@/services/notificationService";

export function ActivityLogsPage() {
  const { data: logs = [], isLoading } = useQuery({
    queryKey: ["activity-logs"],
    queryFn: () => listActivityLogs(150),
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold">System Activity Logs</h1>
        <p className="text-xs text-muted-foreground">
          Immutable audit trail of owner and manager actions across ASM INTERIORS.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Audit History ({logs.length})</CardTitle>
          <CardDescription>Most recent 150 events</CardDescription>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <p className="py-8 text-center text-xs text-muted-foreground">Loading activity logs...</p>
          ) : logs.length === 0 ? (
            <EmptyState
              icon={Activity}
              title="No activity logged yet"
              description="System events will appear automatically as users perform operations."
            />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Timestamp</TableHead>
                  <TableHead>Actor</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Entity</TableHead>
                  <TableHead>Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {logs.map((log) => (
                  <TableRow key={log.id}>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatDateTime(log.created_at)}
                    </TableCell>
                    <TableCell className="text-xs">
                      <p className="font-medium">{log.actor?.full_name || "System"}</p>
                      <Badge variant="outline" className="mt-0.5 uppercase">
                        {log.actor_role || "system"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs font-medium capitalize">
                      {log.action.replace(/_/g, " ")}
                    </TableCell>
                    <TableCell className="text-xs capitalize">
                      {log.entity_type.replace(/_/g, " ")}
                    </TableCell>
                    <TableCell className="max-w-xs truncate font-mono text-[11px] text-muted-foreground">
                      {JSON.stringify(log.metadata)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
