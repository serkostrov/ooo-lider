import { hasAnyRole, hasRole, type CurrentProfile } from "@/lib/profile";

/** Роли, которые создают заявки (инициатор по ТЗ). */
export const REQUEST_INITIATOR_ROLES = ["foreman", "pto"] as const;

export type StagePeople = {
  executor_id?: string | null;
  coexecutor_id?: string | null;
  confirmer_id?: string | null;
  is_closed?: boolean;
  is_excluded?: boolean;
  status_code?: string | null;
};

export function canManageObjects(me: CurrentProfile): boolean {
  return me.is_admin;
}

export function canEditDirectories(me: CurrentProfile): boolean {
  return me.is_admin;
}

export function canCreateRequest(me: CurrentProfile): boolean {
  if (me.is_admin) return true;
  return hasAnyRole(me, REQUEST_INITIATOR_ROLES);
}

/** Удалить заявку — админ и руководитель (roles.is_admin). */
export function canDeleteRequest(me: CurrentProfile): boolean {
  return me.is_admin;
}

/** Работа вне регламента: админ / прораб / ПТО. */
export function canCreateAdhocStage(me: CurrentProfile): boolean {
  if (me.is_admin) return true;
  return hasRole(me, "foreman") || hasRole(me, "pto");
}

export function isRequestInitiatorRole(me: CurrentProfile): boolean {
  return me.is_admin || hasAnyRole(me, REQUEST_INITIATOR_ROLES);
}

export function isRequestOfficeRole(me: CurrentProfile): boolean {
  return me.is_admin || hasRole(me, "office");
}

export function canEditRequestFieldOwner(
  me: CurrentProfile,
  owner: string,
  status: string,
  stepRole: string | null,
): boolean {
  if (owner === "initiator") return (status === "new" || status === "rework") && isRequestInitiatorRole(me);
  if (owner === "office") return status === "ready" && isRequestOfficeRole(me);
  return owner === stepRole && (me.is_admin || hasRole(me, owner));
}

/**
 * Общий реестр (/registry) — админ/руководитель и офис-менеджер.
 * ПТО работает только с реестром на карточке объекта.
 */
export function canAccessRegistry(me: CurrentProfile): boolean {
  return me.is_admin || hasRole(me, "office");
}

/** Реестр на объекте — админ/руководитель, офис и ПТО. */
export function canAccessObjectRegistry(me: CurrentProfile): boolean {
  return me.is_admin || hasRole(me, "office") || hasRole(me, "pto");
}

/** Какие журналы показывать на вкладке реестра объекта — админ и офис. */
export function canConfigureObjectRegistry(me: CurrentProfile): boolean {
  return me.is_admin || hasRole(me, "office");
}

/**
 * Общий раздел «Заявки» (/requests) — без ПТО.
 * ПТО создаёт и ведёт заявки с карточки объекта.
 */
export function canAccessRequestsList(me: CurrentProfile): boolean {
  if (me.is_admin || hasRole(me, "office")) return true;
  if (hasRole(me, "pto")) return false;
  return true;
}

/**
 * Внешние контакты — все роли, кроме чистого прораба.
 * У мультироли (сметчик+снабжение+прораб) доступ есть за счёт не-прорабских ролей.
 */
export function canAccessExternalContacts(me: CurrentProfile): boolean {
  if (me.is_admin) return true;
  const codes = (me.role_codes.length ? me.role_codes : [me.role_code]).filter(Boolean);
  return codes.some((c) => c !== "foreman");
}

function isInitiatorRoleCode(role: string | null | undefined): boolean {
  return !!role && (REQUEST_INITIATOR_ROLES as readonly string[]).includes(role);
}

/** Совпадение роли со шагом сценария: прораб и ПТО взаимозаменяемы. */
export function matchesScenarioRole(me: CurrentProfile, scenarioRole: string | null): boolean {
  if (!scenarioRole) return false;
  if (hasRole(me, scenarioRole)) return true;
  return isInitiatorRoleCode(scenarioRole) && hasAnyRole(me, REQUEST_INITIATOR_ROLES);
}

/** Переход статуса заявки вперёд: сценарий или дефолт (ready → прораб/ПТО, иначе офис). */
export function canAdvanceRequestStatus(
  me: CurrentProfile,
  toStatus: string,
  scenarioRole: string | null,
): boolean {
  if (me.is_admin) return true;
  if (scenarioRole) return matchesScenarioRole(me, scenarioRole);
  if (toStatus === "ready") return hasAnyRole(me, REQUEST_INITIATOR_ROLES);
  return hasRole(me, "office");
}

export function canSendRequestToRework(me: CurrentProfile): boolean {
  return me.is_admin || hasRole(me, "office");
}

/** Откат статуса («Назад») — только офис / админ. Прораб и ПТО двигают заявку только вперёд до «Готова». */
export function canRequestStatusBack(me: CurrentProfile): boolean {
  return me.is_admin || hasRole(me, "office");
}

/** Исключённый этап недоступен всем. Закрытый — правит только админ/руководитель. */
function stageExcluded(stage: StagePeople): boolean {
  return !!stage.is_excluded;
}

/** Править карточку / условия / файлы этапа. */
export function canWorkStage(me: CurrentProfile, stage: StagePeople): boolean {
  if (stageExcluded(stage)) return false;
  if (me.is_admin) return true; // в т.ч. закрытый
  if (stage.is_closed) return false;
  return me.id === stage.executor_id || me.id === stage.coexecutor_id;
}

/**
 * Удалить файл этапа/условия. Админ — всегда (и на закрытом);
 * загрузивший — свой файл (и на закрытом). RLS files_upd — то же правило.
 */
export function canDeleteStageFile(
  me: CurrentProfile,
  stage: StagePeople,
  file: { uploaded_by: string | null },
): boolean {
  if (stageExcluded(stage)) return false;
  if (me.is_admin) return true;
  return !!file.uploaded_by && file.uploaded_by === me.id;
}

/** Назначить исполнителя (админ / руководитель; в т.ч. на закрытом). */
export function canAssignStage(me: CurrentProfile, stage: StagePeople): boolean {
  if (stageExcluded(stage)) return false;
  return me.is_admin;
}

/**
 * Двигать статус этапа (взять, промежуточные, на проверку) — исполнитель / соисполнитель / админ.
 * Без исполнителя «взять в работу» может админ (самоназначение в UI).
 * Закрытый статус через UI не двигаем — только через canReopenClosedStage.
 */
export function canChangeStageStatus(me: CurrentProfile, stage: StagePeople): boolean {
  if (stage.is_excluded || stage.is_closed) return false;
  if (me.is_admin) return true;
  return me.id === stage.executor_id || me.id === stage.coexecutor_id;
}

/** Вернуть закрытый этап в работу — только админ / руководитель. */
export function canReopenClosedStage(me: CurrentProfile, stage: StagePeople): boolean {
  if (stageExcluded(stage)) return false;
  return !!stage.is_closed && me.is_admin;
}

/** Закрыть этап или вернуть с проверки — адресат или админ. */
export function canCloseStage(me: CurrentProfile, stage: StagePeople): boolean {
  if (stage.is_closed || stage.is_excluded) return false;
  if (me.is_admin) return true;
  return !!stage.confirmer_id && me.id === stage.confirmer_id;
}

export function canCompleteStageStep(me: CurrentProfile, stage: StagePeople, stepRole: string): boolean {
  if (stageExcluded(stage)) return false;
  if (me.is_admin) return true; // в т.ч. закрытый
  if (stage.is_closed) return false;
  return hasRole(me, stepRole);
}
