import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { tap } from 'rxjs/operators';
import { concatMap, from, of, toArray } from 'rxjs';
import {
    ButtonComponent,
    DynamicFormComponent,
    DynamicListComponent,
    DynamicListLoader,
    ListColumnConfig,
    ModalComponent
    ,ConfirmDialogComponent,MutationState
} from '@nexacore/shared';
import { PrivilegeService } from '../../../core/services/privilege.service';
import { AuthorizedUiDirective,AuthorizationPolicyService } from '@nexacore/platform';
import {
    PrivilegeDto,
    PrivilegeCatalogDto, PrivilegeModuleDto, PrivilegeSubmoduleDto, PrivilegeFeatureDto,
    PrivilegeModuleRequest, PrivilegeSubmoduleRequest, PrivilegeFeatureRequest,
    PrivilegeFeatureDefinitionDto, PrivilegeActionDefinitionDto,
    PrivilegeRequestDto,
    privilegeFields,
    privilegeInitialValue, PrivilegeImpactDto, moduleFields, submoduleFields, featureFields, nextFeatureCode
} from './privileges.model';
import { PageOperationService } from '../../../core/authorization/page-operation.service';

@Component({
    selector: 'app-privileges-list',
    standalone: true,
    imports: [ButtonComponent, DynamicFormComponent, DynamicListComponent, ModalComponent, AuthorizedUiDirective,ConfirmDialogComponent],
    templateUrl: './privileges-list.component.html',
    styleUrl: './privileges-list.component.scss'
})
export class PrivilegesListComponent {
    private readonly service = inject(PrivilegeService);
    private readonly policy=inject(AuthorizationPolicyService);
    private readonly operations=inject(PageOperationService);
    protected readonly canManage=this.policy.privilegeAllowed('11010100180');
    protected readonly mutation=new MutationState();
    protected readonly error=signal<string|null>(null);
    protected readonly catalogRows=signal<PrivilegeDto[]>([]);
    protected readonly impact=signal<PrivilegeImpactDto|null>(null);
    protected readonly impactOpen=signal(false);
    protected readonly deactivateConfirmOpen=signal(false);
    protected readonly dependencyEntries=computed(()=>Object.entries(this.impact()?.activeDependencies??{}));
    protected readonly codePreview=signal('');
    protected readonly definitions=signal<PrivilegeFeatureDefinitionDto[]>([]);
    protected readonly catalog=signal<PrivilegeCatalogDto>({modules:[],submodules:[],featureTypes:[],features:[]});
    protected readonly activeTab=signal<'privileges'|'modules'|'submodules'|'features'>('privileges');
    protected readonly hierarchyEditorOpen=signal(false);
    protected readonly hierarchyEditorInitialValue=signal<Record<string,unknown>>({});
    protected readonly hierarchyEditorTitle=signal('');
    protected readonly hierarchyFields=computed(()=>{
        const editing=this.hierarchyEditingId!==null;
        if(this.activeTab()==='modules')return moduleFields(editing);
        if(this.activeTab()==='submodules')return submoduleFields(this.catalog().modules,editing);
        return featureFields(this.catalog(),editing);
    });
    protected hierarchyEditingId:number|null=null;
    private editingModule:PrivilegeModuleDto|null=null;
    private editingSubmodule:PrivilegeSubmoduleDto|null=null;
    private editingFeature:PrivilegeFeatureDto|null=null;

    protected readonly catalogEditorOpen = signal(false);
    protected readonly catalogEditorInitialValue = signal<Record<string, unknown>>({});
    protected readonly privilegeFields = computed(() => privilegeFields(this.definitions(), this.catalogEditorInitialValue(),this.editingPrivilegeId!==null));
    protected readonly selectedActionCodes=signal<Set<string>>(new Set());
    protected readonly availableActionGroups=computed(()=>{
        const value=this.catalogEditorInitialValue();
        const definition=this.definitions().find(item=>item.moduleCode===value['moduleCode']&&item.submoduleCode===value['submoduleCode']
            &&item.featureTypeCode===value['featureTypeCode']&&item.featureCode===value['featureCode']);
        const groups=new Map<string,PrivilegeActionDefinitionDto[]>();
        for(const action of definition?.actions??[]){const group=action.actionGroup||'OTHER';groups.set(group,[...(groups.get(group)??[]),action]);}
        return [...groups.entries()].map(([key,actions])=>({key,label:this.actionGroupLabel(key),actions}));
    });
    protected readonly selectedPrivilegeCodes=computed(()=>this.availableActionGroups().flatMap(group=>group.actions)
        .filter(action=>this.selectedActionCodes().has(action.actionCode)).map(action=>action.privilegeCode));
    protected editingPrivilegeId: number | null = null;

    private readonly catalogList = viewChild<DynamicListComponent<PrivilegeDto>>('catalogList');
    private readonly moduleList = viewChild<DynamicListComponent<PrivilegeModuleDto>>('moduleList');
    private readonly submoduleList = viewChild<DynamicListComponent<PrivilegeSubmoduleDto>>('submoduleList');
    private readonly featureList = viewChild<DynamicListComponent<PrivilegeFeatureDto>>('featureList');
    private readonly hierarchyForm = viewChild<DynamicFormComponent>('hierarchyForm');

    constructor() {
        this.service.definitions().subscribe({
            next: definitions => this.definitions.set(definitions),
            error: error => this.fail(error, 'Privilege dropdown options could not be loaded.')
        });
        this.reloadHierarchy();
    }

    protected readonly loadCatalog: DynamicListLoader<PrivilegeDto> = params =>
        this.service.search(params.query,params.page-1,params.pageSize).pipe(tap(result=>this.catalogRows.set(result.items)));

    protected readonly catalogColumns=computed<ListColumnConfig<PrivilegeDto>[]>(() => [
        { key: 'privilegeCode', header: 'Privilege Code' },
        { key: 'moduleName', header: 'Module' },
        { key: 'submoduleName', header: 'Submodule' },
        { key: 'featureName', header: 'Feature' },
        { key: 'actionName', header: 'Action' },
        { key: 'active', header: 'Status', type: 'badge', status: (row) => (row.active ? 'verified' : 'draft') },
        {
            key: 'actions',
            header: '',
            align: 'end',
            type: 'actions',
            actions: [
                {icon:'eye',label:'Dependency impact',onClick:(row:PrivilegeDto)=>this.openImpact(row)},
                ...(this.canManage() ? [{ icon: 'edit', label: 'Edit', onClick: (row:PrivilegeDto) => this.openCatalogEditor(row) },
                    {icon:'ban',label:'Deactivate safely',danger:true,onClick:(row:PrivilegeDto)=>this.openDeactivate(row)}] : [])
            ]
        }
    ]);

    protected readonly moduleColumns:ListColumnConfig<PrivilegeModuleDto>[]=[
        {key:'moduleCode',header:'Code'},{key:'name',header:'Module'},
        {key:'active',header:'Status',type:'badge',status:row=>row.active?'verified':'draft'},
        {key:'actions',header:'',align:'end',type:'actions',actions:[{icon:'edit',label:'Edit',onClick:row=>this.openModuleEditor(row)}]}
    ];
    protected readonly submoduleColumns:ListColumnConfig<PrivilegeSubmoduleDto>[]=[
        {key:'moduleCode',header:'Module code'},{key:'submoduleCode',header:'Code'},{key:'name',header:'Submodule'},
        {key:'active',header:'Status',type:'badge',status:row=>row.active?'verified':'draft'},
        {key:'actions',header:'',align:'end',type:'actions',actions:[{icon:'edit',label:'Edit',onClick:row=>this.openSubmoduleEditor(row)}]}
    ];
    protected readonly featureColumns:ListColumnConfig<PrivilegeFeatureDto>[]=[
        {key:'moduleCode',header:'Module'},{key:'submoduleCode',header:'Submodule'},
        {key:'featureTypeCode',header:'Type'},{key:'featureCode',header:'Code'},{key:'name',header:'Feature'},
        {key:'active',header:'Status',type:'badge',status:row=>row.active?'verified':'draft'},
        {key:'actions',header:'',align:'end',type:'actions',actions:[{icon:'edit',label:'Edit',onClick:row=>this.openFeatureEditor(row)}]}
    ];

    protected readonly loadModules:DynamicListLoader<PrivilegeModuleDto>=params=>of(this.pageRows(
        this.catalog().modules,params.query,params.page,params.pageSize,row=>`${row.moduleCode} ${row.name}`));
    protected readonly loadSubmodules:DynamicListLoader<PrivilegeSubmoduleDto>=params=>of(this.pageRows(
        this.catalog().submodules,params.query,params.page,params.pageSize,row=>`${row.moduleCode} ${row.submoduleCode} ${row.name}`));
    protected readonly loadFeatures:DynamicListLoader<PrivilegeFeatureDto>=params=>of(this.pageRows(
        this.catalog().features,params.query,params.page,params.pageSize,row=>`${row.moduleCode} ${row.submoduleCode} ${row.featureTypeCode} ${row.featureCode} ${row.name}`));

    protected selectTab(tab:'privileges'|'modules'|'submodules'|'features'):void {this.activeTab.set(tab);}
    protected createForActiveTab():void {
        if(this.activeTab()==='privileges'){this.openCatalogEditor(null);return;}
        if(this.activeTab()==='modules')this.openModuleEditor(null);
        else if(this.activeTab()==='submodules')this.openSubmoduleEditor(null);
        else this.openFeatureEditor(null);
    }
    protected createLabel():string {
        return ({privileges:'New Privilege',modules:'New Module',submodules:'New Submodule',features:'New Feature'} as const)[this.activeTab()];
    }

    private openModuleEditor(row:PrivilegeModuleDto|null):void {
        if(!this.canManage())return;this.clearHierarchyEditing();this.editingModule=row;this.hierarchyEditingId=row?.id??null;
        this.hierarchyEditorTitle.set(row?'Edit Module':'Create Module');
        this.hierarchyEditorInitialValue.set(row?{moduleCode:row.moduleCode,name:row.name}:{});this.hierarchyEditorOpen.set(true);
    }
    private openSubmoduleEditor(row:PrivilegeSubmoduleDto|null):void {
        if(!this.canManage())return;this.clearHierarchyEditing();this.editingSubmodule=row;this.hierarchyEditingId=row?.id??null;
        this.hierarchyEditorTitle.set(row?'Edit Submodule':'Create Submodule');
        const module=this.catalog().modules.find(item=>item.id===row?.moduleId);
        this.hierarchyEditorInitialValue.set(row?{moduleDisplay:`${module?.name??row.moduleCode} (${row.moduleCode})`,submoduleCode:row.submoduleCode,name:row.name}:{});this.hierarchyEditorOpen.set(true);
    }
    private openFeatureEditor(row:PrivilegeFeatureDto|null):void {
        if(!this.canManage())return;this.clearHierarchyEditing();this.editingFeature=row;this.hierarchyEditingId=row?.id??null;
        this.hierarchyEditorTitle.set(row?'Edit Feature':'Create Feature');
        const submodule=this.catalog().submodules.find(item=>item.id===row?.submoduleId);const type=this.catalog().featureTypes.find(item=>item.id===row?.featureTypeId);
        this.hierarchyEditorInitialValue.set(row?{submoduleDisplay:`${submodule?.name??row.submoduleCode} (${row.moduleCode}${row.submoduleCode})`,featureTypeDisplay:`${type?.name??row.featureTypeCode} (${row.featureTypeCode})`,featureCode:row.featureCode,name:row.name}:{});this.hierarchyEditorOpen.set(true);
    }
    protected closeHierarchyEditor():void {this.hierarchyEditorOpen.set(false);this.clearHierarchyEditing();}
    protected hierarchyEditorChanged(value:Record<string,unknown>):void {
        if(this.activeTab()!=='features'||this.editingFeature)return;
        const submoduleId=this.numberOrNull(value['submoduleId']);
        const featureTypeId=this.numberOrNull(value['featureTypeId']);
        const generated=nextFeatureCode(this.catalog().features,submoduleId,featureTypeId);
        const control=this.hierarchyForm()?.form()?.get('featureCode');
        const nextValue=generated??'';
        if(control?.value!==nextValue)control?.setValue(nextValue,{emitEvent:false});
        if(submoduleId!==null&&featureTypeId!==null&&!generated){
            this.error.set('No feature codes remain for the selected submodule and feature type.');
        }else if(this.error()==='No feature codes remain for the selected submodule and feature type.')this.error.set(null);
    }
    protected saveHierarchyEditor(value:Record<string,unknown>):void {
        if(!this.canManage()||!this.mutation.begin())return;
        let save$;
        if(this.activeTab()==='modules'){
            const row=this.editingModule;const request:PrivilegeModuleRequest={id:row?.id??null,moduleCode:row?.moduleCode??String(value['moduleCode']??''),name:String(value['name']??''),active:row?.active??true};
            save$=this.service.saveModule(request);
        }else if(this.activeTab()==='submodules'){
            const row=this.editingSubmodule;const request:PrivilegeSubmoduleRequest={id:row?.id??null,moduleId:row?.moduleId??Number(value['moduleId']),submoduleCode:row?.submoduleCode??String(value['submoduleCode']??''),name:String(value['name']??''),active:row?.active??true};
            save$=this.service.saveSubmodule(request);
        }else{
            const row=this.editingFeature;const request:PrivilegeFeatureRequest={id:row?.id??null,submoduleId:row?.submoduleId??Number(value['submoduleId']),featureTypeId:row?.featureTypeId??Number(value['featureTypeId']),featureCode:row?.featureCode??String(value['featureCode']??''),name:String(value['name']??''),active:row?.active??true};
            save$=this.service.saveFeature(request);
        }
        save$.subscribe({next:()=>{this.mutation.succeed();this.hierarchyEditorOpen.set(false);this.clearHierarchyEditing();this.reloadHierarchy();this.reloadDefinitions();},error:error=>this.fail(error,'Catalog entry save was rejected.')});
    }

    private reloadHierarchy():void {this.service.catalog().subscribe({next:value=>{this.catalog.set(value);this.moduleList()?.reload();this.submoduleList()?.reload();this.featureList()?.reload();},error:error=>this.fail(error,'Privilege catalog hierarchy could not be loaded.')});}
    private reloadDefinitions():void {this.service.definitions().subscribe({next:value=>this.definitions.set(value),error:error=>this.fail(error,'Privilege dropdown options could not be reloaded.')});}
    private clearHierarchyEditing():void {this.hierarchyEditingId=null;this.editingModule=null;this.editingSubmodule=null;this.editingFeature=null;}
    private numberOrNull(value:unknown):number|null {const parsed=Number(value);return value===null||value===''||!Number.isInteger(parsed)?null:parsed;}
    private pageRows<T>(rows:T[],query:string,page:number,pageSize:number,text:(row:T)=>string):{items:T[];total:number} {
        const needle=(query??'').trim().toLowerCase();const filtered=needle?rows.filter(row=>text(row).toLowerCase().includes(needle)):rows;
        const start=(page-1)*pageSize;return{items:filtered.slice(start,start+pageSize),total:filtered.length};
    }

    protected openCatalogEditor(row: PrivilegeDto | null): void {
        if(!this.canManage())return;
        this.editingPrivilegeId = row?.id ?? null;
        this.selectedActionCodes.set(new Set());
        this.catalogEditorInitialValue.set(privilegeInitialValue(row));
        this.catalogEditorOpen.set(true);
        this.codePreview.set(row?.privilegeCode??''); this.error.set(null);
    }

    protected closeCatalogEditor(): void {
        this.catalogEditorOpen.set(false);
    }

    protected catalogEditorChanged(value: Record<string, unknown>): void {
        const previous = this.catalogEditorInitialValue();
        const next = { ...value };
        const hierarchy = ['moduleCode', 'submoduleCode', 'featureTypeCode', 'featureCode'] as const;
        const changedAt = hierarchy.findIndex(key => previous[key] !== next[key]);
        if (changedAt >= 0) {
            hierarchy.slice(changedAt + 1).forEach(key => next[key] = null);
            next['actionCode'] = null;
            this.selectedActionCodes.set(new Set());
        }
        this.catalogEditorInitialValue.set(next);
        this.codePreview.set(['moduleCode', 'submoduleCode', 'featureTypeCode', 'featureCode', 'actionCode']
            .map(key => String(next[key] ?? '')).join(''));
    }

    protected saveCatalogEditor(value: Record<string, unknown>): void {
        if(!this.canManage() || !this.mutation.begin())return;
        if(this.editingPrivilegeId===null){this.saveCreatedPrivileges(value);return;}
        const code=`${value['moduleCode']??''}${value['submoduleCode']??''}${value['featureTypeCode']??''}${value['featureCode']??''}${value['actionCode']??''}`;
        this.codePreview.set(code);
        if(!/^\d{11}$/.test(code)){this.mutation.fail('Privilege code must contain 2+2+2+3+2 digits.');this.error.set(this.mutation.error());return;}
        if(this.catalogRows().some(row=>row.privilegeCode===code && row.id!==this.editingPrivilegeId)){
            this.mutation.fail('Privilege code collides with an existing catalog entry.');this.error.set(this.mutation.error());return;}
        const definition=this.definitions().find(item=>item.moduleCode===value['moduleCode'] && item.submoduleCode===value['submoduleCode']
            && item.featureTypeCode===value['featureTypeCode'] && item.featureCode===value['featureCode']);
        const action=definition?.actions.find(item=>item.actionCode===value['actionCode']);
        if(!definition || !action){this.mutation.fail('Select a valid module, submodule, feature type, feature, and action.');this.error.set(this.mutation.error());return;}
        const request: PrivilegeRequestDto = {
            id:this.editingPrivilegeId,
            moduleCode: value['moduleCode'] as string,
            moduleName: definition.moduleName,
            submoduleCode: value['submoduleCode'] as string,
            submoduleName: definition.submoduleName,
            featureTypeCode: value['featureTypeCode'] as string,
            featureTypeName: definition.featureTypeName,
            featureCode: value['featureCode'] as string,
            featureName: definition.featureName,
            actionCode: value['actionCode'] as string,
            actionName: action.actionName,
            active: true
        };
        this.service.save(request).subscribe({next:() => {this.mutation.succeed();
            this.catalogEditorOpen.set(false);
            this.editingPrivilegeId = null;
            this.catalogList()?.reload();
        },error:error=>this.fail(error,'Privilege save was rejected.')});
    }

    protected toggleAction(actionCode:string,checked:boolean):void {
        this.selectedActionCodes.update(current=>{const next=new Set(current);checked?next.add(actionCode):next.delete(actionCode);return next;});
    }

    private saveCreatedPrivileges(value:Record<string,unknown>):void {
        const definition=this.definitions().find(item=>item.moduleCode===value['moduleCode']&&item.submoduleCode===value['submoduleCode']
            &&item.featureTypeCode===value['featureTypeCode']&&item.featureCode===value['featureCode']);
        const actions=(definition?.actions??[]).filter(action=>this.selectedActionCodes().has(action.actionCode));
        if(!definition||actions.length===0){this.mutation.fail('Select a valid hierarchy and at least one action.');this.error.set(this.mutation.error());return;}
        const requests=actions.map(action=>({id:null,moduleCode:definition.moduleCode,moduleName:definition.moduleName,
            submoduleCode:definition.submoduleCode,submoduleName:definition.submoduleName,featureTypeCode:definition.featureTypeCode,
            featureTypeName:definition.featureTypeName,featureCode:definition.featureCode,featureName:definition.featureName,
            actionCode:action.actionCode,actionName:action.actionName,active:true} satisfies PrivilegeRequestDto));
        from(requests).pipe(concatMap(request=>this.service.save(request)),toArray()).subscribe({next:()=>{
            this.mutation.succeed();this.catalogEditorOpen.set(false);this.selectedActionCodes.set(new Set());this.catalogList()?.reload();
        },error:error=>{this.catalogList()?.reload();this.fail(error,'One or more privileges could not be created. Reloaded the list to show any completed actions.');}});
    }

    private actionGroupLabel(group:string):string {return ({READ_ONLY:'Read-only and low-impact',DATA_CHANGE:'Data creation and modification',
        WORKFLOW:'Workflow decisions',LIFECYCLE:'Lifecycle',DESTRUCTIVE:'Destructive',SYSTEM:'System administration',OTHER:'Other'} as Record<string,string>)[group]??group;}

    protected openImpact(row:PrivilegeDto):void {this.service.impact(row.privilegeCode).subscribe({next:value=>{this.impact.set(value);this.impactOpen.set(true);},error:error=>this.fail(error,'Privilege impact could not be loaded.')});}
    protected openDeactivate(row:PrivilegeDto):void {if(!this.canManage())return;this.service.impact(row.privilegeCode).subscribe({next:value=>{this.impact.set(value);this.deactivateConfirmOpen.set(true);},error:error=>this.fail(error,'Privilege impact could not be loaded.')});}
    protected confirmDeactivate():void {const impact=this.impact();if(!impact||!this.mutation.begin())return;this.service.deactivate(impact.privilegeCode,impact.version).subscribe({next:result=>{
        this.mutation.succeed();this.deactivateConfirmOpen.set(false);this.impact.set(result.impact);this.catalogList()?.reload();},error:error=>this.fail(error,'Privilege deactivation was rejected.')});}
    protected cancelDeactivate():void {this.deactivateConfirmOpen.set(false);this.impact.set(null);}
    private fail(error:unknown,fallback:string):void {const failure=this.operations.failure(error,fallback);if(this.mutation.pending())this.mutation.failStructured(failure.message,failure.code,failure.traceId);this.error.set(this.operations.display(failure));}

}
