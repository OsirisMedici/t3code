import {
  DndContext,
  type DragEndEvent,
  type DragStartEvent,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { restrictToParentElement, restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import type { UsageProviderKind } from "@t3tools/contracts/usage";
import { T, part, plural, useGT } from "gt-react";
import { ChevronDownIcon, GripVerticalIcon } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { InlineButton } from "../ui/button";
import { Menu, MenuCheckboxItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { PROVIDER_PRESENTATION, moveProviderByStep, reorderProviders } from "./usageProviders";

function ProviderMark({
  provider,
  className,
}: {
  readonly provider: UsageProviderKind;
  readonly className: string;
}) {
  const presentation = PROVIDER_PRESENTATION[provider];
  return (
    <ProviderInstanceIcon
      driverKind={presentation.driverKind}
      displayName={presentation.label}
      iconClassName={className}
    />
  );
}

function SortableProviderItem({
  provider,
  checked,
  isAnyDragging,
  isFirst,
  isLast,
  onToggle,
  onKeyboardMove,
  shouldSuppressClick,
}: {
  readonly provider: UsageProviderKind;
  readonly checked: boolean;
  readonly isAnyDragging: boolean;
  readonly isFirst: boolean;
  readonly isLast: boolean;
  readonly onToggle: (provider: UsageProviderKind, checked: boolean) => void;
  readonly onKeyboardMove: (provider: UsageProviderKind, delta: -1 | 1) => void;
  readonly shouldSuppressClick: () => boolean;
}) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: provider,
  });

  const style: CSSProperties = {
    transform: CSS.Translate.toString(transform),
    transition: isDragging ? undefined : transition,
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (
      event.altKey &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.shiftKey &&
      (event.key === "ArrowUp" || event.key === "ArrowDown")
    ) {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "ArrowUp" && !isFirst) {
        onKeyboardMove(provider, -1);
      } else if (event.key === "ArrowDown" && !isLast) {
        onKeyboardMove(provider, 1);
      }
    }
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      data-provider-id={provider}
      data-dragging={isDragging ? "true" : undefined}
      className={cn(
        "group/provider-row touch-none select-none rounded-sm motion-reduce:transition-none",
        isDragging
          ? "relative z-20 cursor-grabbing bg-popover shadow-md ring-1 ring-border/80"
          : isAnyDragging
            ? "pointer-events-none"
            : "cursor-grab active:cursor-grabbing",
      )}
      onClickCapture={(event) => {
        if (shouldSuppressClick()) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
    >
      <MenuCheckboxItem
        checked={checked}
        closeOnClick={false}
        aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
        onKeyDown={handleKeyDown}
        onCheckedChange={(nextChecked) => {
          if (shouldSuppressClick()) return;
          onToggle(provider, nextChecked);
        }}
      >
        <span className="-me-2 flex min-w-0 items-center gap-2">
          <ProviderMark provider={provider} className="size-3.5" />
          <span className="min-w-0 flex-1 truncate">{PROVIDER_PRESENTATION[provider].label}</span>
          <GripVerticalIcon
            aria-hidden
            className="pointer-events-none ms-1 size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity duration-150 motion-reduce:transition-none group-hover/provider-row:opacity-45 group-has-[:focus-visible]/provider-row:opacity-45 group-data-[dragging=true]/provider-row:opacity-80"
          />
        </span>
      </MenuCheckboxItem>
    </div>
  );
}

export function UsageProviderFilter({
  providerOrder,
  hiddenProviders,
  onHiddenProvidersChange,
  onOrderChange,
}: {
  readonly providerOrder: readonly UsageProviderKind[];
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
  readonly onHiddenProvidersChange: (hiddenProviders: readonly UsageProviderKind[]) => void;
  readonly onOrderChange: (providerOrder: readonly UsageProviderKind[]) => void;
}) {
  const gt = useGT();
  const [draggingProvider, setDraggingProvider] = useState<UsageProviderKind | null>(null);
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears any pending post-drag click-suppression timer on unmount
  useEffect(
    () => () => {
      if (suppressTimerRef.current !== null) {
        globalThis.window.clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = null;
      }
    },
    [],
  );

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 4 },
    }),
  );

  const visible = providerOrder.filter((provider) => !hiddenProviders.has(provider));
  const label =
    visible.length === providerOrder.length
      ? gt`All providers`
      : visible.length === 0
        ? gt`No providers`
        : visible.length === 1
          ? PROVIDER_PRESENTATION[visible[0]!].label
          : gt`${plural(
              { count: visible.length },
              {
                one: part`${{ count: visible.length }} providers`,
                other: part`${{ count: visible.length }} providers`,
              },
            )}`;

  const handleDragStart = (event: DragStartEvent) => {
    if (suppressTimerRef.current !== null) {
      globalThis.window.clearTimeout(suppressTimerRef.current);
      suppressTimerRef.current = null;
    }
    suppressClickRef.current = true;
    setDraggingProvider(event.active.id as UsageProviderKind);
  };

  const finishDrag = () => {
    setDraggingProvider(null);
    if (suppressTimerRef.current !== null) {
      globalThis.window.clearTimeout(suppressTimerRef.current);
    }
    suppressTimerRef.current = globalThis.window.setTimeout(() => {
      suppressClickRef.current = false;
      suppressTimerRef.current = null;
    }, 0);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const activeProvider = event.active.id as UsageProviderKind;
    const overProvider = event.over?.id as UsageProviderKind | undefined;
    finishDrag();
    if (!overProvider || activeProvider === overProvider) return;
    const nextOrder = reorderProviders(providerOrder, activeProvider, overProvider);
    if (nextOrder !== providerOrder) {
      onOrderChange(nextOrder);
    }
  };

  const handleDragCancel = () => {
    finishDrag();
  };

  const handleToggleProvider = (provider: UsageProviderKind, checked: boolean) => {
    onHiddenProvidersChange(
      providerOrder.filter((entry) => (entry === provider ? !checked : hiddenProviders.has(entry))),
    );
  };

  const handleKeyboardMove = (provider: UsageProviderKind, delta: -1 | 1) => {
    const nextOrder = moveProviderByStep(providerOrder, provider, delta);
    if (nextOrder !== providerOrder) {
      onOrderChange(nextOrder);
    }
  };

  const shouldSuppressClick = () => suppressClickRef.current;

  return (
    <Menu>
      <MenuTrigger render={<InlineButton />} className="group/usage-provider min-w-0 max-w-full">
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDownIcon
          className="size-3.5 shrink-0 text-muted-foreground opacity-60 transition-opacity group-hover/usage-provider:opacity-100 group-focus-visible/usage-provider:opacity-100 group-data-popup-open/usage-provider:opacity-100"
          aria-hidden
        />
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuCheckboxItem
          checked={hiddenProviders.size === 0}
          closeOnClick={false}
          onCheckedChange={(checked) => {
            if (shouldSuppressClick()) return;
            onHiddenProvidersChange(checked ? [] : providerOrder);
          }}
        >
          <T>All providers</T>
        </MenuCheckboxItem>
        <MenuSeparator />
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          modifiers={[restrictToVerticalAxis, restrictToParentElement]}
          onDragStart={handleDragStart}
          onDragEnd={handleDragEnd}
          onDragCancel={handleDragCancel}
        >
          <SortableContext items={[...providerOrder]} strategy={verticalListSortingStrategy}>
            <div className="relative flex flex-col" data-slot="usage-provider-sortable-list">
              {providerOrder.map((provider, index) => (
                <SortableProviderItem
                  key={provider}
                  provider={provider}
                  checked={!hiddenProviders.has(provider)}
                  isAnyDragging={draggingProvider !== null}
                  isFirst={index === 0}
                  isLast={index === providerOrder.length - 1}
                  onToggle={handleToggleProvider}
                  onKeyboardMove={handleKeyboardMove}
                  shouldSuppressClick={shouldSuppressClick}
                />
              ))}
            </div>
          </SortableContext>
        </DndContext>
      </MenuPopup>
    </Menu>
  );
}
