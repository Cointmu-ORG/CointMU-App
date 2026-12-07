import * as Sentry from "@sentry/electron/main";
import { BreadcrumbCategory } from "./eventAllowlist";

const reportedEndpoints = new Set<string>();

/**
 * Records a gateway that answered for another chain (design 1.4: the case to
 * investigate). Every failure is a breadcrumb; each endpoint is reported once
 * per run. Only the endpoint id from the build's gateway list is sent, never
 * its address.
 * @param endpointId - The gateway's id.
 */
export function reportGatewayChainFailure(endpointId: string): void {
  const message = `gateway chain check failed: ${endpointId}`;
  Sentry.addBreadcrumb({
    category: BreadcrumbCategory.GATEWAY,
    level: "warning",
    message,
  });
  if (reportedEndpoints.has(endpointId)) return;
  reportedEndpoints.add(endpointId);
  Sentry.captureMessage(message, { level: "warning" });
}
