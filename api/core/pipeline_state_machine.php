<?php
// pipeline_state_machine.php - Enforces pipeline stage transitions and rejects invalid states

if (!function_exists('normalizeLeadStage')) {
    /**
     * Maps user-provided status string into standard canonical pipeline stage.
     * Returns null if the status string is unrecognized (e.g. "banana").
     */
    function normalizeLeadStage($status) {
        if ($status === null || $status === '') return null;
        $s = trim(strtolower($status));
        if ($s === 'new') return 'New';
        if ($s === 'contacted') return 'Contacted';
        if ($s === 'qualified') return 'Qualified';
        if ($s === 'closed' || $s === 'won' || $s === 'closed-won' || $s === 'closed won') return 'Closed';
        if ($s === 'lost' || $s === 'closed-lost' || $s === 'closed lost') return 'Lost';
        return null;
    }
}

if (!function_exists('getAllowedStageTransitions')) {
    /**
     * Defines permitted state transitions in the sales pipeline:
     * New → Contacted → Qualified → Won/Lost
     */
    function getAllowedStageTransitions($currentStage) {
        $norm = normalizeLeadStage($currentStage);
        if (!$norm) return [];

        $map = [
            'New' => ['Contacted', 'Lost'],
            'Contacted' => ['Qualified', 'Lost', 'New'],
            'Qualified' => ['Closed', 'Lost', 'Contacted'],
            'Closed' => ['New'],
            'Lost' => ['New']
        ];

        return $map[$norm] ?? [];
    }
}

if (!function_exists('validateInitialLeadStage')) {
    /**
     * Validates status upon initial lead creation.
     * Newly created leads must start in 'New' or 'Contacted'.
     */
    function validateInitialLeadStage($status) {
        if ($status === null || trim($status) === '') {
            return ['valid' => true, 'normalized' => 'New'];
        }

        $norm = normalizeLeadStage($status);
        if (!$norm) {
            return [
                'valid' => false,
                'code' => 422,
                'error' => "Invalid pipeline stage: '{$status}'. Allowed stages are: New, Contacted, Qualified, Closed (Won), Lost."
            ];
        }

        if ($norm !== 'New' && $norm !== 'Contacted') {
            return [
                'valid' => false,
                'code' => 422,
                'error' => "A new lead cannot be registered directly in stage '{$norm}'. Initial stage must be 'New' or 'Contacted'."
            ];
        }

        return ['valid' => true, 'normalized' => $norm];
    }
}

if (!function_exists('validateStageTransition')) {
    /**
     * Validates whether moving a lead from $currentStatus to $targetStatus
     * is permitted by the state machine rules.
     */
    function validateStageTransition($currentStatus, $targetStatus, $role = null) {
        $targetNorm = normalizeLeadStage($targetStatus);
        if (!$targetNorm) {
            return [
                'valid' => false,
                'code' => 422,
                'error' => "Invalid pipeline stage: '{$targetStatus}'. Allowed stages are: New, Contacted, Qualified, Closed (Won), Lost."
            ];
        }

        $currentNorm = normalizeLeadStage($currentStatus);
        // If current lead record has no status or an unknown legacy status, allow transitioning to any valid stage
        if (!$currentNorm) {
            return ['valid' => true, 'target' => $targetNorm, 'current' => 'New'];
        }

        // Same stage transition is a no-op
        if ($currentNorm === $targetNorm) {
            return ['valid' => true, 'target' => $targetNorm, 'current' => $currentNorm];
        }

        $allowed = getAllowedStageTransitions($currentNorm);

        // Check if transition is explicitly allowed
        if (in_array($targetNorm, $allowed)) {
            return ['valid' => true, 'target' => $targetNorm, 'current' => $currentNorm];
        }

        // Format user-friendly allowed names
        $allowedLabels = array_map(function($st) {
            if ($st === 'Closed') return 'Closed (Won)';
            if ($st === 'Lost') return 'Closed-Lost';
            return $st;
        }, $allowed);

        $allowedStr = empty($allowedLabels) ? 'None (Terminal stage — use Recycle Lead)' : implode(', ', $allowedLabels);

        return [
            'valid' => false,
            'code' => 422,
            'error' => "Invalid stage transition: Cannot move lead from '{$currentStatus}' to '{$targetStatus}'. Allowed transitions from '{$currentNorm}': {$allowedStr}."
        ];
    }
}

