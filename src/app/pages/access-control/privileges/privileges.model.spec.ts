import { describe, expect, it } from 'vitest';
import { nextFeatureCode, PrivilegeFeatureDto } from './privileges.model';

const feature = (submoduleId:number, featureTypeId:number, featureCode:string):PrivilegeFeatureDto => ({
    id:Number(featureCode), submoduleId, moduleCode:'11', submoduleCode:'01', featureTypeId,
    featureTypeCode:'01', featureCode, name:`Feature ${featureCode}`, active:true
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
