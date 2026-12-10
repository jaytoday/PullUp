"use client";

import { Button } from "@astryxdesign/core/Button";
import { Dialog } from "@astryxdesign/core/Dialog";
import { Heading } from "@astryxdesign/core/Heading";
import { Layout, LayoutContent, LayoutFooter, LayoutHeader } from "@astryxdesign/core/Layout";
import { HStack } from "@astryxdesign/core/Stack";
import { AgentSetupCard } from "./agent-setup-card";

/** Modal wrapper around `AgentSetupCard` for the signed-in top bar and Settings screen. */
export function AgentSetupDialog({
  isOpen,
  onOpenChange,
}: {
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      width={680}
      data-testid="pullup-agent-setup-dialog"
    >
      <Layout
        header={
          <LayoutHeader hasDivider>
            <Heading level={2}>Coding Agent Setup</Heading>
          </LayoutHeader>
        }
        content={
          <LayoutContent>
            {isOpen && <AgentSetupCard mode="handoff" onClose={() => onOpenChange(false)} />}
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <HStack justify="end">
              <Button label="Done" variant="ghost" onClick={() => onOpenChange(false)} />
            </HStack>
          </LayoutFooter>
        }
      />
    </Dialog>
  );
}
