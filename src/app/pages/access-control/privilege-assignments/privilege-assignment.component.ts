import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin, map, Observable, switchMap } from 'rxjs';
import { ApplicationContextService, AuthorizationPolicyService } from '@nexacore/platform';
import { AssignmentChecklistComponent, ButtonComponent, ReplacementSummaryComponent } from '@nexacore/shared';
import { PrivilegeService } from '../../../core/services/privilege.service';
import { RoleService } from '../../../core/services/role.service';
import { ClientApplicationService } from '../../../core/services/client-application.service';
import { LayoutService } from '../../../core/services/layout.service';
import { PrivilegeDto } from '../privileges/privileges.model';
import { RoleDto } from '../users/user.model';
import { ClientApplicationDto } from '../access-control.model';
import { RoutePrivilegePolicyDto, UiPrivilegePolicyDto } from '../../layout/layout.model';

type AssignmentType = 'role' | 'client' | 'ui-policy' | 'route-policy';
type AssignmentTarget = RoleDto | ClientApplicationDto | UiPrivilegePolicyDto | RoutePrivilegePolicyDto;
type LoadStatus = 'idle' | 'loading' | 'loaded' | 'saving' | 'error';

interface TargetOption { key: string; label: string; value: AssignmentTarget; clientCode?: string | null; }

@Component({
    selector: 'app-privilege-assignment',
    standalone: true,
    imports: [FormsModule, AssignmentChecklistComponent, ButtonComponent, ReplacementSummaryComponent],
    templateUrl: './privilege-assignment.component.html',
    styleUrl: './privilege-assignment.component.scss'
})
export class PrivilegeAssignmentComponent {
    private readonly privilegesApi = inject(PrivilegeService);
    private readonly rolesApi = inject(RoleService);
    private readonly clientsApi = inject(ClientApplicationService);
    private readonly layoutApi = inject(LayoutService);
    private readonly context = inject(ApplicationContextService);
    private readonly policy = inject(AuthorizationPolicyService);

    protected readonly assignmentType = signal<AssignmentType>('role');
    protected readonly targetKey = signal('');
    protected readonly targets = signal<TargetOption[]>([]);
    protected readonly privileges = signal<PrivilegeDto[]>([]);
    protected readonly selectedCodes = signal<ReadonlySet<string>>(new Set());
    private readonly originalCodes = signal<ReadonlySet<string>>(new Set());
    private readonly assignmentVersion = signal<string | null>(null);
    protected readonly status = signal<LoadStatus>('idle');
    protected readonly error = signal<string | null>(null);
    protected readonly success = signal<string | null>(null);

    protected readonly typeOptions = computed(() => [
        ...(this.policy.isActionAllowed('roles.manage') && this.policy.isActionAllowed('privileges.assign')
            ? [{value: 'role' as const, label: 'Role'}] : []),
        ...(this.policy.isActionAllowed('client-applications.assign-feature')
            ? [{value: 'client' as const, label: 'Client feature access'}] : []),
        ...(this.policy.isActionAllowed('layout.manage') ? [
            {value: 'ui-policy' as const, label: 'UI action policy'},
            {value: 'route-policy' as const, label: 'Route policy'}
        ] : [])
    ]);
    protected readonly selectedTarget = computed(() => this.targets().find(item => item.key === this.targetKey()) ?? null);
    protected readonly canSave = computed(() => this.status() === 'loaded' && !!this.selectedTarget() &&
        !this.sameCodes(this.originalCodes(), this.selectedCodes()));
    protected readonly summary = computed(() => {
        const original=this.originalCodes(); const selected=this.selectedCodes();
        return {additions:[...selected].filter(code=>!original.has(code)), removals:[...original].filter(code=>!selected.has(code)),
            unchanged:[...selected].filter(code=>original.has(code))};
    });
    protected readonly versionLabel = computed(() => this.assignmentVersion());
    protected readonly codeLabel = (code:string) => code;
    protected readonly privilegeKey = (item:PrivilegeDto) => item.privilegeCode;
    protected readonly privilegeLabel = (item:PrivilegeDto) => `${item.featureName} — ${item.actionName}`;
    protected readonly privilegeDetail = (item:PrivilegeDto) => item.privilegeCode;
    protected readonly privilegeGroup = (item:PrivilegeDto) => `${item.moduleName} — ${item.submoduleName}`;

    constructor() {
        this.privilegesApi.list().subscribe({
            next: rows => this.privileges.set(rows.filter(item => item.active)),
            error: () => this.error.set('The privilege catalog could not be loaded.')
        });
        const first=this.typeOptions()[0]?.value;
        if(first) { this.assignmentType.set(first); this.loadTargets(); }
        else this.error.set('You do not have permission to manage privilege assignments.');
    }

    protected typeChanged(value:AssignmentType):void { this.assignmentType.set(value); this.loadTargets(); }
    protected targetChanged(key:string):void {
        this.targetKey.set(key); this.resetSelection();
        const target=this.selectedTarget()?.value; if(!target)return;
        this.status.set('loading'); this.error.set(null); this.success.set(null);
        if(this.assignmentType()==='role') {
            this.rolesApi.privilegeAssignments((target as RoleDto).id).subscribe({
                next: value=>this.loaded(value.items,value.version), error:()=>this.failed('Current role privileges could not be loaded.')});
        } else if(this.assignmentType()==='client') {
            const tenantId=this.context.effectiveTenant()?.tenantId;
            if(tenantId==null){this.failed('An effective tenant is required for client feature access.');return;}
            this.clientsApi.featurePermissions((target as ClientApplicationDto).id,tenantId).subscribe({
                next: codes=>this.loaded([...codes],null),error:()=>this.failed('Current client feature privileges could not be loaded.')});
        } else {
            this.loaded([...(target as UiPrivilegePolicyDto|RoutePrivilegePolicyDto).privilegeCodes],
                this.assignmentType()==='ui-policy'?String((target as UiPrivilegePolicyDto).version):null);
        }
    }

    protected togglePrivilege(change:{item:PrivilegeDto;selected:boolean}):void {
        const next=new Set(this.selectedCodes()); change.selected?next.add(change.item.privilegeCode):next.delete(change.item.privilegeCode);
        this.selectedCodes.set(next); this.success.set(null);
    }

    protected save():void {
        const option=this.selectedTarget(); if(!option||!this.canSave())return;
        const codes=[...this.selectedCodes()]; this.status.set('saving'); this.error.set(null); this.success.set(null);
        const target=option.value; let request$:Observable<unknown>;
        if(this.assignmentType()==='role') {
            const version=this.assignmentVersion(); if(!version){this.failed('Reload the role assignment before saving.');return;}
            request$=this.privilegesApi.assignToRole((target as RoleDto).id,codes,version);
        } else if(this.assignmentType()==='client') {
            const tenantId=this.context.effectiveTenant()?.tenantId; if(tenantId==null){this.failed('An effective tenant is required.');return;}
            request$=this.clientsApi.assignFeaturePermissions((target as ClientApplicationDto).id,tenantId,codes);
        } else if(this.assignmentType()==='ui-policy') {
            const row=target as UiPrivilegePolicyDto;
            request$=this.layoutApi.uiPolicySave({version:row.version,clientCode:row.clientCode,actionCode:row.actionCode,
                matchMode:row.matchMode as 'ANY'|'ALL',active:row.active,privilegeCodes:codes});
        } else {
            const row=target as RoutePrivilegePolicyDto;
            request$=this.layoutApi.routePolicySave({clientCode:option.clientCode??null,routeUrl:row.routeUrl,
                matchMode:row.matchMode as 'ANY'|'ALL',privilegeCodes:codes});
        }
        request$.subscribe({next:()=>{this.originalCodes.set(new Set(codes));this.status.set('loaded');
            this.success.set(`Privileges saved for ${option.label}.`);},error:()=>this.failed('Privilege replacement was rejected. Reload the target before retrying.')});
    }

    protected reload():void { const key=this.targetKey(); if(key)this.targetChanged(key); else this.loadTargets(); }

    private loadTargets():void {
        this.targetKey.set(''); this.targets.set([]); this.resetSelection(); this.status.set('loading'); this.error.set(null); this.success.set(null);
        const type=this.assignmentType();
        if(type==='role') this.rolesApi.list(this.context.effectiveTenant()?.tenantId).subscribe({
            next:rows=>this.targetsLoaded(rows.map(row=>({key:String(row.id),label:`${row.name} (${row.roleCode})`,value:row}))),
            error:()=>this.failed('Roles could not be loaded.')});
        else if(type==='client') this.clientsApi.list().subscribe({next:rows=>this.targetsLoaded(rows.filter(row=>row.status==='ACTIVE')
            .map(row=>({key:String(row.id),label:`${row.clientName} (${row.clientCode})`,value:row}))),error:()=>this.failed('Clients could not be loaded.')});
        else if(type==='ui-policy') this.clientsApi.list().pipe(switchMap(clients => {
            const contexts=[null,...clients.filter(client=>client.status==='ACTIVE').map(client=>client.clientCode)];
            return forkJoin(contexts.map(clientCode=>this.layoutApi.uiPolicyList(clientCode)));
        })).subscribe({next:groups=>{
            const rows=new Map<number,UiPrivilegePolicyDto>();groups.flat().forEach(row=>rows.set(row.id,row));
            this.targetsLoaded([...rows.values()].map(row=>({key:String(row.id),
                label:`${row.actionCode} — ${row.clientCode??'All clients'} (${row.matchMode})`,value:row})));
        },error:()=>this.failed('UI policies could not be loaded.')});
        else this.clientsApi.list().pipe(switchMap(clients => {
            const contexts=[null,...clients.filter(client=>client.status==='ACTIVE').map(client=>client.clientCode)];
            const requests = contexts.map(clientCode => this.layoutApi.routePolicyList(clientCode).pipe(
                map(rows => rows.map(row => ({row, clientCode})))
            ));
            return forkJoin(requests);
        })).subscribe({next:groups=>{
            const seen=new Set<string>();const options:TargetOption[]=[];
            groups.flat().forEach(({row,clientCode})=>{const key=`${clientCode??'*'}:${row.routeUrl}`;
                if(seen.has(key))return;seen.add(key);options.push({key,label:`${row.routeUrl} — ${clientCode??'All clients'} (${row.matchMode})`,value:row,clientCode});});
            this.targetsLoaded(options);
        },error:()=>this.failed('Route policies could not be loaded.')});
    }
    private targetsLoaded(rows:TargetOption[]):void { this.targets.set(rows);this.status.set('idle');if(!rows.length)this.error.set('No assignment targets are available.'); }
    private loaded(codes:string[],version:string|null):void {const selected=new Set(codes);this.originalCodes.set(selected);this.selectedCodes.set(new Set(selected));this.assignmentVersion.set(version);this.status.set('loaded');}
    private failed(message:string):void {this.status.set('error');this.error.set(message);}
    private resetSelection():void {this.originalCodes.set(new Set());this.selectedCodes.set(new Set());this.assignmentVersion.set(null);this.status.set('idle');}
    private sameCodes(left:ReadonlySet<string>,right:ReadonlySet<string>):boolean {return left.size===right.size&&[...left].every(code=>right.has(code));}
}
