'use strict';

// Single source of truth for consulting-module enums and roles.
// Mirrored in docs/consulting-portal/ROLE_PERMISSIONS.md and API_CONTRACTS.md.

const USER_TYPES = Object.freeze(['staff', 'client']);

const STAFF_ROLES = Object.freeze(['super_admin', 'admin', 'consultant', 'trainer']);

const CLIENT_ROLES = Object.freeze([
  'client_admin',
  'client_director',
  'client_manager',
  'client_training_coordinator',
]);

const USER_STATUSES = Object.freeze(['invited', 'active', 'deactivated']);

const ORGANISATION_STATUSES = Object.freeze(['onboarding', 'active', 'on_hold', 'completed', 'archived']);

const PROJECT_STATUSES = Object.freeze([
  'not_started',
  'onboarding',
  'in_progress',
  'awaiting_client_information',
  'awaiting_beaumont_review',
  'awaiting_client_approval',
  'completed',
  'on_hold',
]);

const DELIVERABLE_STATUSES = Object.freeze([
  'not_started',
  'in_progress',
  'draft',
  'submitted_for_review',
  'awaiting_client_feedback',
  'amendments_required',
  'approved',
  'completed',
]);

// Deliverable statuses in which a client may submit feedback or approval.
const DELIVERABLE_CLIENT_REVIEWABLE = Object.freeze(['submitted_for_review', 'awaiting_client_feedback']);

const FEEDBACK_DECISIONS = Object.freeze(['comment', 'amendments_requested', 'approved']);

module.exports = {
  USER_TYPES,
  STAFF_ROLES,
  CLIENT_ROLES,
  USER_STATUSES,
  ORGANISATION_STATUSES,
  PROJECT_STATUSES,
  DELIVERABLE_STATUSES,
  DELIVERABLE_CLIENT_REVIEWABLE,
  FEEDBACK_DECISIONS,
};
