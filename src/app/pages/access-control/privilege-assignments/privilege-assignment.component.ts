import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgTemplateOutlet } from '@angular/common';
import { forkJoin } from 'rxjs';
import { ApplicationContextService } from '@nexacore/platform';
import { AssignmentChecklistComponent, ButtonComponent, ReplacementSummaryComponent } from '@nexacore/shared';
import { PrivilegeService } from '../../../core/services/privilege.service';
import { RoleService } from '../../../core/services/role.service';
import { ClientApplicationService } from '../../../core/services/client-application.service';
import { LayoutService } from '../../../core/services/layout.service';
import { PrivilegeAssignmentBundleRequest, PrivilegeDto } from '../privileges/privileges.model';
import { RoleDto } from '../users/user.model';
import { ClientApplicationDto } from '../access-control.model';
import { RoutePrivilegePolicyDto, UiPrivilegePolicyDto } from '../../layout/layout.model';

type SlotName='client'|'role'|'ui'|'route';
interface FeatureOption { key:string; label:string; privileges:PrivilegeDto[]; }
interface SlotState { all:ReadonlySet<string>; original:ReadonlySet<string>; loading:boolean; saving:boolean; error:string|null; success:string|null; version:string|null; }
const emptySlot=():SlotState=>({all:new Set(),original:new Set(),loading:false,saving:false,error:null,success:null,version:null});

@Component({selector:'app-privilege-assignment',standalone:true,
    imports:[FormsModule,NgTemplateOutlet,AssignmentChecklistComponent,ButtonComponent,ReplacementSummaryComponent],
    templateUrl:'./privilege-assignment.component.html',styleUrl:'./privilege-assignment.component.scss'})
export class PrivilegeAssignmentComponent {
    private readonly privilegesApi=inject(PrivilegeService);private readonly rolesApi=inject(RoleService);
    private readonly clientsApi=inject(ClientApplicationService);private readonly layoutApi=inject(LayoutService);
    private readonly context=inject(ApplicationContextService);
    protected readonly clients=signal<ClientApplicationDto[]>([]);protected readonly clientId=signal<number|null>(null);
    protected readonly catalog=signal<PrivilegeDto[]>([]);protected readonly featureKey=signal('');
    protected readonly roles=signal<RoleDto[]>([]);protected readonly roleId=signal<number|null>(null);
    protected readonly uiPolicies=signal<UiPrivilegePolicyDto[]>([]);protected readonly uiPolicyId=signal<number|null>(null);
    protected readonly routePolicies=signal<RoutePrivilegePolicyDto[]>([]);protected readonly routeUrl=signal('');
    protected readonly clientSlot=signal<SlotState>(emptySlot());protected readonly roleSlot=signal<SlotState>(emptySlot());
    protected readonly uiSlot=signal<SlotState>(emptySlot());protected readonly routeSlot=signal<SlotState>(emptySlot());
    protected readonly pageError=signal<string|null>(null);
    protected readonly pageSuccess=signal<string|null>(null);protected readonly savingAll=signal(false);
    protected readonly features=computed<FeatureOption[]>(()=>{const grouped=new Map<string,PrivilegeDto[]>();this.catalog().filter(row=>row.active).forEach(row=>{
        const key=`${row.moduleCode}:${row.submoduleCode}:${row.featureTypeCode}:${row.featureCode}`;grouped.set(key,[...(grouped.get(key)??[]),row]);});
        return [...grouped.entries()].map(([key,privileges])=>({key,label:`${privileges[0].moduleName} / ${privileges[0].submoduleName} / ${privileges[0].featureName}`,privileges}));});
    protected readonly featurePrivileges=computed(()=>this.features().find(item=>item.key===this.featureKey())?.privileges??[]);
    protected readonly featureCodes=computed(()=>new Set(this.featurePrivileges().map(item=>item.privilegeCode)));
    protected readonly featureUiPolicies=computed(()=>{const codes=this.featureCodes();return this.uiPolicies()
        .filter(policy=>policy.privilegeCodes.some(code=>codes.has(code)));});
    protected readonly featureRoutePolicies=computed(()=>{const codes=this.featureCodes();return this.routePolicies()
        .filter(policy=>policy.privilegeCodes.some(code=>codes.has(code)));});
    protected readonly selectedClient=computed(()=>this.clients().find(item=>item.id===this.clientId())??null);
    protected readonly selectedRole=computed(()=>this.roles().find(item=>item.id===this.roleId())??null);
    protected readonly selectedUiPolicy=computed(()=>this.featureUiPolicies().find(item=>item.id===this.uiPolicyId())??null);
    protected readonly selectedRoutePolicy=computed(()=>this.featureRoutePolicies().find(item=>item.routeUrl===this.routeUrl())??null);
    protected readonly canSaveAll=computed(()=>!!this.selectedClient()&&!!this.selectedRole()&&!!this.selectedUiPolicy()&&!!this.selectedRoutePolicy()
        &&!!this.roleSlot().version&&!this.savingAll()&&(['client','role','ui','route'] as SlotName[]).some(slot=>this.changed(slot)));
    protected readonly privilegeKey=(item:PrivilegeDto)=>item.privilegeCode;protected readonly privilegeLabel=(item:PrivilegeDto)=>item.actionName;
    protected readonly privilegeDetail=(item:PrivilegeDto)=>item.privilegeCode;protected readonly privilegeGroup=()=>'';
    protected readonly codeLabel=(code:string)=>{const privilege=this.catalog().find(item=>item.privilegeCode===code);return privilege?`${privilege.actionName} (${code})`:code;};

    constructor(){forkJoin({catalog:this.privilegesApi.list(),clients:this.clientsApi.list(),roles:this.rolesApi.list(this.context.effectiveTenant()?.tenantId)})
        .subscribe({next:({catalog,clients,roles})=>{this.catalog.set(catalog);this.clients.set(clients.filter(row=>row.status==='ACTIVE'));this.roles.set(roles);
            this.clientId.set(this.clients()[0]?.id??null);this.featureKey.set(this.features()[0]?.key??'');this.loadClientContext();},
            error:()=>this.pageError.set('Privilege assignment data could not be loaded.')});}
    protected clientChanged(value:number):void{this.clientId.set(Number(value));this.loadClientContext();}
    protected featureChanged(value:string):void{this.featureKey.set(value);const policies=this.featureUiPolicies();
        if(!policies.some(policy=>policy.id===this.uiPolicyId()))this.uiPolicyChanged(policies[0]?.id??null);
        const routes=this.featureRoutePolicies();if(!routes.some(policy=>policy.routeUrl===this.routeUrl()))this.routeChanged(routes[0]?.routeUrl??'');}
    protected roleChanged(value:number|null):void{this.roleId.set(value?Number(value):null);this.loadRole();}
    protected uiPolicyChanged(value:number|null):void{this.uiPolicyId.set(value?Number(value):null);const row=this.selectedUiPolicy();this.uiSlot.set(row?this.loaded(row.privilegeCodes,String(row.version)):emptySlot());}
    protected routeChanged(value:string):void{this.routeUrl.set(value);const row=this.selectedRoutePolicy();this.routeSlot.set(row?this.loaded(row.privilegeCodes,null):emptySlot());}
    protected selected(slot:SlotName):ReadonlySet<string>{const all=this.slot(slot)().all,feature=this.featureCodes();return new Set([...all].filter(code=>feature.has(code)));}
    protected summary(slot:SlotName){const state=this.slot(slot)(),feature=this.featureCodes();const original=new Set([...state.original].filter(code=>feature.has(code))),selected=new Set([...state.all].filter(code=>feature.has(code)));
        return{additions:[...selected].filter(code=>!original.has(code)),removals:[...original].filter(code=>!selected.has(code)),unchanged:[...selected].filter(code=>original.has(code))};}
    protected changed(slot:SlotName):boolean{const state=this.slot(slot)();return !this.same(state.all,state.original);}
    protected toggle(slot:SlotName,change:{item:PrivilegeDto;selected:boolean}):void{this.slot(slot).update(state=>{const all=new Set(state.all);change.selected?all.add(change.item.privilegeCode):all.delete(change.item.privilegeCode);return{...state,all,error:null,success:null};});}
    protected saveAll():void{const client=this.selectedClient(),role=this.selectedRole(),ui=this.selectedUiPolicy(),route=this.selectedRoutePolicy();
        const tenantId=this.context.effectiveTenant()?.tenantId,roleVersion=this.roleSlot().version;if(!client||!role||!ui||!route||tenantId==null||!roleVersion)return;
        const request:PrivilegeAssignmentBundleRequest={
            client:{clientApplicationId:client.id,tenantId,privilegeCodes:[...this.clientSlot().all]},
            role:{roleId:role.id,version:roleVersion,privilegeCodes:[...this.roleSlot().all]},
            uiPolicy:{version:ui.version,clientCode:ui.clientCode,actionCode:ui.actionCode,matchMode:ui.matchMode as 'ANY'|'ALL',active:ui.active,privilegeCodes:[...this.uiSlot().all]},
            routePolicy:{clientCode:client.clientCode,routeUrl:route.routeUrl,matchMode:route.matchMode as 'ANY'|'ALL',privilegeCodes:[...this.routeSlot().all]}};
        this.savingAll.set(true);this.pageError.set(null);this.pageSuccess.set(null);
        this.privilegesApi.saveAssignmentBundle(request).subscribe({next:()=>{this.savingAll.set(false);(['client','role','ui','route'] as SlotName[]).forEach(slot=>this.slot(slot).update(state=>({...state,original:new Set(state.all)})));this.pageSuccess.set('All four privilege assignments were saved.');},
            error:()=>{this.savingAll.set(false);this.pageError.set('The assignments were not saved. Reload the page and retry.');}});}
    private loadClientContext():void{const client=this.selectedClient(),tenantId=this.context.effectiveTenant()?.tenantId;this.uiPolicies.set([]);this.routePolicies.set([]);this.roleId.set(null);this.resetSlots();if(!client||tenantId==null)return;
        this.clientSlot.set({...emptySlot(),loading:true});forkJoin({clientCodes:this.clientsApi.featurePermissions(client.id,tenantId),ui:this.layoutApi.uiPolicyList(client.clientCode),route:this.layoutApi.routePolicyList(client.clientCode)})
            .subscribe({next:({clientCodes,ui,route})=>{this.clientSlot.set(this.loaded(clientCodes,null));this.uiPolicies.set(ui);this.routePolicies.set(route);this.uiPolicyId.set(this.featureUiPolicies()[0]?.id??null);this.routeUrl.set(this.featureRoutePolicies()[0]?.routeUrl??'');this.uiPolicyChanged(this.uiPolicyId());this.routeChanged(this.routeUrl());},
                error:()=>this.clientSlot.set({...emptySlot(),error:'Client assignments could not be loaded.'})});}
    private loadRole():void{const role=this.selectedRole();this.roleSlot.set(emptySlot());if(!role)return;this.roleSlot.set({...emptySlot(),loading:true});this.rolesApi.privilegeAssignments(role.id).subscribe({next:value=>this.roleSlot.set(this.loaded(value.items,value.version)),error:()=>this.roleSlot.set({...emptySlot(),error:'Role privileges could not be loaded.'})});}
    private loaded(codes:Iterable<string>,version:string|null):SlotState{const all=new Set(codes);return{...emptySlot(),all,original:new Set(all),version};}
    private slot(name:SlotName){return({client:this.clientSlot,role:this.roleSlot,ui:this.uiSlot,route:this.routeSlot} as const)[name];}
    private resetSlots():void{this.clientSlot.set(emptySlot());this.roleSlot.set(emptySlot());this.uiSlot.set(emptySlot());this.routeSlot.set(emptySlot());}
    private same(left:ReadonlySet<string>,right:ReadonlySet<string>):boolean{return left.size===right.size&&[...left].every(code=>right.has(code));}
}
