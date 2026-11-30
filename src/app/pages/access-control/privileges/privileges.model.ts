import { FieldConfig } from '@nexacore/shared';

// Mirrors backend DTOs 1:1 (com.nexacore.authmodule.core.dto.PrivilegeRequestDto/PrivilegeDto,
// com.nexacore.authmodule.core.dto.SubMenuRequestDto/SubMenuDto) — field names/casing match the
// JSON the backend actually sends/receives.

export interface PrivilegeDto {
    id: number;
    privilegeCode: string;
    moduleCode: string;
    moduleName: string;
    submoduleCode: string;
    submoduleName: string;
    featureTypeCode: string;
    featureTypeName: string;
    featureCode: string;
    featureName: string;
    actionCode: string;
    actionName: string;
    active: boolean;
}

export interface FeaturePrivilegeRow {
    featureKey: string;
    moduleCode: string;
    moduleName: string;
    submoduleCode: string;
    submoduleName: string;
    featureTypeCode: string;
    featureTypeName: string;
    featureCode: string;
    featureName: string;
    privilegeCodes: string;
    actionNames: string;
    active: boolean;
    privileges: PrivilegeDto[];
}

export interface FeaturePrivilegesSaveRequest {
    moduleCode: string;
    submoduleCode: string;
    featureTypeCode: string;
    featureCode: string;
    actionCodes: string[];
}

export interface PrivilegeAssignmentBundleRequest {
    client: { clientApplicationId:number; tenantId:number; privilegeCodes:string[] };
    role: { roleId:number; version:string; privilegeCodes:string[] };
    uiPolicy: { version:number; clientCode:string|null; actionCode:string; matchMode:'ANY'|'ALL'; active:boolean; privilegeCodes:string[] };
    routePolicy: { clientCode:string; routeUrl:string; matchMode:'ANY'|'ALL'; privilegeCodes:string[] };
}

export function groupPrivilegesByFeature(rows: PrivilegeDto[]): FeaturePrivilegeRow[] {
    const groups = new Map<string, PrivilegeDto[]>();
    for (const row of rows) {
        const key = `${row.moduleCode}:${row.submoduleCode}:${row.featureTypeCode}:${row.featureCode}`;
        groups.set(key, [...(groups.get(key) ?? []), row]);
    }
    return [...groups.entries()].map(([featureKey, privileges]) => {
        const first = privileges[0];
        const active = privileges.filter(item => item.active);
        return {
            featureKey,
            moduleCode: first.moduleCode,
            moduleName: first.moduleName,
            submoduleCode: first.submoduleCode,
            submoduleName: first.submoduleName,
            featureTypeCode: first.featureTypeCode,
            featureTypeName: first.featureTypeName,
            featureCode: first.featureCode,
            featureName: first.featureName,
            privilegeCodes: active.map(item => item.privilegeCode).join(', '),
            actionNames: active.map(item => item.actionName).join(', '),
            active: active.length > 0,
            privileges
        };
    });
}

export interface PrivilegeImpactDto { privilegeId:number; privilegeCode:string; version:string; activeDependencies:Record<string,number>; totalActiveDependencies:number; }
export interface PrivilegeDeactivateResultDto { deactivated:boolean; impact:PrivilegeImpactDto; }

export interface PrivilegeActionDefinitionDto {
    actionCode: string;
    actionName: string;
    actionGroup?: string | null;
    privilegeCode: string;
}

export interface PrivilegeFeatureDefinitionDto {
    moduleCode: string;
    moduleName: string;
    submoduleCode: string;
    submoduleName: string;
    featureTypeCode: string;
    featureTypeName: string;
    featureCode: string;
    featureName: string;
    actions: PrivilegeActionDefinitionDto[];
}

export interface PrivilegeRequestDto {
    id:number|null;
    moduleCode: string;
    moduleName: string;
    submoduleCode: string;
    submoduleName: string;
    featureTypeCode: string;
    featureTypeName: string;
    featureCode: string;
    featureName: string;
    actionCode: string;
    actionName: string;
    active: boolean | null;
}

export interface PrivilegeModuleDto { id:number; moduleCode:string; name:string; active:boolean; }
export interface PrivilegeSubmoduleDto { id:number; moduleId:number; moduleCode:string; submoduleCode:string; name:string; active:boolean; }
export interface PrivilegeFeatureTypeDto { id:number; featureTypeCode:string; name:string; active:boolean; }
export interface PrivilegeFeatureDto { id:number; submoduleId:number; moduleCode:string; submoduleCode:string; featureTypeId:number; featureTypeCode:string; featureCode:string; name:string; active:boolean; }
export interface PrivilegeCatalogDto {
    modules:PrivilegeModuleDto[];
    submodules:PrivilegeSubmoduleDto[];
    featureTypes:PrivilegeFeatureTypeDto[];
    features:PrivilegeFeatureDto[];
}
export interface PrivilegeModuleRequest { id:number|null; moduleCode:string; name:string; active:boolean; }
export interface PrivilegeSubmoduleRequest { id:number|null; moduleId:number; submoduleCode:string; name:string; active:boolean; }
export interface PrivilegeFeatureRequest { id:number|null; submoduleId:number; featureTypeId:number; featureCode:string; name:string; active:boolean; }

export const PRIVILEGE_PRIVILEGES = {
    view: '11010100101',
    manage: '11010100180',
    assign: '11010100181'
} as const;

type PrivilegeSelection = Partial<Record<'moduleCode' | 'submoduleCode' | 'featureTypeCode' | 'featureCode' | 'actionCode', unknown>>;

function options(rows: PrivilegeFeatureDefinitionDto[], code: keyof PrivilegeFeatureDefinitionDto, name: keyof PrivilegeFeatureDefinitionDto) {
    const unique = new Map<string, string>();
    rows.forEach(row => unique.set(String(row[code]), String(row[name])));
    return [...unique].map(([value, label]) => ({ label: `${label} (${value})`, value }));
}

export function privilegeFields(definitions: PrivilegeFeatureDefinitionDto[], selection: PrivilegeSelection, includeAction=true): FieldConfig[] {
    const moduleCode = String(selection.moduleCode ?? '');
    const submoduleCode = String(selection.submoduleCode ?? '');
    const featureTypeCode = String(selection.featureTypeCode ?? '');
    const featureCode = String(selection.featureCode ?? '');
    const moduleRows = definitions.filter(row => row.moduleCode === moduleCode);
    const submoduleRows = moduleRows.filter(row => row.submoduleCode === submoduleCode);
    const featureTypeRows = submoduleRows.filter(row => row.featureTypeCode === featureTypeCode);
    const featureRows = featureTypeRows.filter(row => row.featureCode === featureCode);
    const actionOptions = featureRows.flatMap(row => row.actions ?? [])
        .filter((action, index, all) => all.findIndex(candidate => candidate.actionCode === action.actionCode) === index)
        .map(action => ({ label: `${action.actionName} (${action.actionCode})`, value: action.actionCode }));
    return [
        { type: 'dropdown', key: 'moduleCode', label: 'Module', placeholder: 'Select a module', required: true, options: options(definitions, 'moduleCode', 'moduleName') },
        { type: 'dropdown', key: 'submoduleCode', label: 'Submodule', placeholder: moduleCode ? 'Select a submodule' : 'Select a module first', required: true, options: options(moduleRows, 'submoduleCode', 'submoduleName') },
        { type: 'dropdown', key: 'featureTypeCode', label: 'Feature Type', placeholder: submoduleCode ? 'Select a feature type' : 'Select a submodule first', required: true, options: options(submoduleRows, 'featureTypeCode', 'featureTypeName') },
        { type: 'dropdown', key: 'featureCode', label: 'Feature', placeholder: featureTypeCode ? 'Select a feature' : 'Select a feature type first', required: true, options: options(featureTypeRows, 'featureCode', 'featureName') },
        ...(includeAction ? [{ type: 'dropdown' as const, key: 'actionCode', label: 'Action', placeholder: featureCode ? 'Select an action' : 'Select a feature first', required: true, options: actionOptions }] : []),
        // Deactivation is intentionally excluded from ordinary save; it requires an impact review.
    ];
}

export function privilegeInitialValue(row: PrivilegeDto | null): Record<string, unknown> {
    if (!row) {
        return { active: true };
    }
    return {
        moduleCode: row.moduleCode,
        submoduleCode: row.submoduleCode,
        featureTypeCode: row.featureTypeCode,
        featureCode: row.featureCode,
        actionCode: row.actionCode,
        active: row.active
    };
}

export function moduleFields(editing:boolean):FieldConfig[] {
    return [
        { type:'text', key:'moduleCode', label:'Module code', required:true, onlyNumber:true, minLength:2, maxLength:2, readonly:editing },
        { type:'text', key:'name', label:'Module name', required:true }
    ];
}

export function submoduleFields(modules:PrivilegeModuleDto[], editing:boolean):FieldConfig[] {
    return [
        ...(editing
            ? [{ type:'text' as const, key:'moduleDisplay', label:'Module', readonly:true }]
            : [{ type:'dropdown' as const, key:'moduleId', label:'Module', required:true,
                options:modules.filter(row=>row.active).map(row=>({value:row.id,label:`${row.name} (${row.moduleCode})`})) }]),
        { type:'text', key:'submoduleCode', label:'Submodule code', required:true, onlyNumber:true, minLength:2, maxLength:2, readonly:editing },
        { type:'text', key:'name', label:'Submodule name', required:true }
    ];
}

export function featureFields(catalog:PrivilegeCatalogDto, editing:boolean):FieldConfig[] {
    return [
        ...(editing
            ? [{ type:'text' as const, key:'submoduleDisplay', label:'Submodule', readonly:true },
                { type:'text' as const, key:'featureTypeDisplay', label:'Feature type', readonly:true }]
            : [{ type:'dropdown' as const, key:'submoduleId', label:'Submodule', required:true,
                options:catalog.submodules.filter(row=>row.active).map(row=>({value:row.id,label:`${row.name} (${row.moduleCode}${row.submoduleCode})`})) },
                { type:'dropdown' as const, key:'featureTypeId', label:'Feature type', required:true,
                options:catalog.featureTypes.filter(row=>row.active).map(row=>({value:row.id,label:`${row.name} (${row.featureTypeCode})`})) }]),
        { type:'text', key:'featureCode', label:'Feature code', required:true, onlyNumber:true, minLength:3, maxLength:3, readonly:true },
        { type:'text', key:'name', label:'Feature name', required:true }
    ];
}

export function nextFeatureCode(
    features: PrivilegeFeatureDto[],
    submoduleId: number | null,
    featureTypeId: number | null
): string | null {
    if (submoduleId == null || featureTypeId == null) return null;
    const lastCode = features
        .filter(row => row.submoduleId === submoduleId && row.featureTypeId === featureTypeId)
        .map(row => Number(row.featureCode))
        .filter(code => Number.isInteger(code) && code >= 0 && code <= 999)
        .reduce((highest, code) => Math.max(highest, code), 0);
    if (lastCode >= 999) return null;
    return String(lastCode + 1).padStart(3, '0');
}
