import { describe, expect, it } from 'vitest';
import { groupPrivilegesByFeature, nextFeatureCode, PrivilegeDto, PrivilegeFeatureDto } from './privileges.model';

const feature = (submoduleId:number, featureTypeId:number, featureCode:string):PrivilegeFeatureDto => ({
    id:Number(featureCode), submoduleId, moduleCode:'11', submoduleCode:'01', featureTypeId,
    featureTypeCode:'01', featureCode, name:`Feature ${featureCode}`, active:true
});

describe('groupPrivilegesByFeature', () => {
    it('returns one row per feature with its active privileges', () => {
        const base = {
            id: 1, moduleCode: '11', moduleName: 'System', submoduleCode: '01', submoduleName: 'Access',
            featureTypeCode: '01', featureTypeName: 'Setup', featureCode: '001', featureName: 'Privileges', active: true
        };
        const rows: PrivilegeDto[] = [
            {...base, privilegeCode: '11010100101', actionCode: '01', actionName: 'View'},
            {...base, id: 2, privilegeCode: '11010100102', actionCode: '02', actionName: 'Create'},
            {...base, id: 3, featureCode: '002', featureName: 'Roles', privilegeCode: '11010100201', actionCode: '01', actionName: 'View'}
        ];

        const grouped = groupPrivilegesByFeature(rows);

        expect(grouped).toHaveLength(2);
        expect(grouped[0].actionNames).toBe('View, Create');
        expect(grouped[0].privileges).toHaveLength(2);
    });
});

describe('nextFeatureCode', () => {
    it('increments the highest code only within the selected parent hierarchy', () => {
        const features=[feature(2,3,'001'),feature(2,3,'009'),feature(2,4,'050'),feature(5,3,'080')];
        expect(nextFeatureCode(features,2,3)).toBe('010');
    });

    it('starts at 001 and reports an exhausted hierarchy', () => {
        expect(nextFeatureCode([],2,3)).toBe('001');
        expect(nextFeatureCode([feature(2,3,'999')],2,3)).toBeNull();
        expect(nextFeatureCode([],null,3)).toBeNull();
    });
});
