"use client";

import React from "react";
import { Drawer } from "@taintzero/ui";
import { Bell, CheckCircle2, AlertTriangle, ArrowRight } from "lucide-react";
import Link from "next/link";

export interface AppNotification {
  id: string;
  title: string;
  message: string;
  time: string;
  type: "quote" | "payment" | "freeze" | "expiry" | "general";
  href?: string;
  read: boolean;
}

export interface NotificationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  notifications: AppNotification[];
  onMarkAllRead?: () => void;
}

export function NotificationDrawer({
  isOpen,
  onClose,
  notifications,
  onMarkAllRead,
}: NotificationDrawerProps) {
  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={
        <div className="flex items-center gap-2">
          <Bell className="h-4 w-4 text-brand-muted" />
          <span>Notifications</span>
        </div>
      }
      footer={
        onMarkAllRead && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="font-mono text-xs text-muted transition-colors hover:text-foreground"
          >
            Mark all as read
          </button>
        )
      }
    >
      <div className="space-y-3">
        {notifications.length === 0 ? (
          <p className="py-8 text-center font-mono text-xs text-subtle">
            No notifications yet.
          </p>
        ) : (
          notifications.map((n) => (
            <div
              key={n.id}
              className={`rounded-xl border p-4 transition-colors ${
                n.read
                  ? "border-tint/[0.04] bg-tint/[0.01]"
                  : "border-brand/30 bg-brand/[0.04]"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2">
                  {n.type === "freeze" ? (
                    <AlertTriangle className="h-4 w-4 text-danger-light" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 text-success-light" />
                  )}
                  <h4 className="font-mono text-xs font-semibold text-foreground">
                    {n.title}
                  </h4>
                </div>
                <span className="font-mono text-3xs text-subtle">
                  {n.time}
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed font-light text-muted">
                {n.message}
              </p>
              {n.href && (
                <Link
                  href={n.href}
                  onClick={onClose}
                  className="mt-2.5 inline-flex items-center gap-1 font-mono text-xs text-brand-muted hover:text-brand-soft"
                >
                  <span>View trade</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              )}
            </div>
          ))
        )}
      </div>
    </Drawer>
  );
}
