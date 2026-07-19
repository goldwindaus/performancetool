import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';

export default function SmartFieldFeedback({ feedback, loading }) {
  if (loading) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-muted-foreground mt-1">
        <Loader2 className="w-3 h-3 animate-spin" />
        Analysing...
      </div>
    );
  }

  if (!feedback) return null;

  if (feedback.ok) {
    return (
      <div className="flex items-center gap-1.5 text-xs text-green-700 mt-1">
        <CheckCircle2 className="w-3 h-3 flex-shrink-0" />
        Looks good
      </div>
    );
  }

  return (
    <div className="flex items-start gap-1.5 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-md px-2.5 py-2 mt-1">
      <AlertTriangle className="w-3 h-3 flex-shrink-0 mt-0.5" />
      <span>{feedback.message}</span>
    </div>
  );
}