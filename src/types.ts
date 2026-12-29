export interface ServiceJob {
  jobNumber: string; // Column A: unique within month (e.g. 010126)
  callDate: string; // Column B: YYYY-MM-DD
  jobStatus: '-- Select --' | 'Done' | 'Inprogress' | 'Sale Support' | 'Cancelled' | 'Pending'; // Column C
  pmCycle: string; // Column D: e.g. 01/2026 (PM only)
  jobType: '-- Select --' | 'PM' | 'CM' | 'IB' | 'FCO' | 'Ortho'; // Column E
  pmTimesTotal?: string; // Column: Times/Total PM
  hospitalName: string; // Column F
  department: string; // Column G
  equipmentName: string; // Column H (Zenition 70, Zenition 50, EPIQ ELITE, Affiniti 50, etc.)
  serialNumber: string; // Column I
  equipmentType: string; // Column J
  problemDescription: string; // Column K
  safetyQ1: 'No' | 'Yes' | 'N/A'; // Column L
  safetyQ2: 'No' | 'Yes' | 'N/A'; // Column M
  customerName: string; // Column N
  customerPhone: string; // Column O
  buildingFloor: string; // Column P
  engineerName: string; // Column Q
  engineer2?: string;
  engineer3?: string;
  engineer4?: string;
  serviceDate: string; // Column R: defaults to Call Date
  warrantyStatus: 'Guarantee' | 'Contract' | 'SaleSupport' | 'Paid Repair' | '-- Select --'; // Column S
  remark: string; // Column T
  documentStatus: string; // Column U: Job, PATool, etc.
  revenue: number; // Column V: Revenue
  cost: number; // Column W: Cost
  product: string; // Column X: Product
  isRepair?: boolean;
  isComplain?: boolean;
  spareParts?: string;
  sparePartSerial?: string;
  sparePartDescription?: string;
  sparePartRemark?: string;
  spareParts2?: string;
  sparePartSerial2?: string;
  sparePartDescription2?: string;
  sparePartRemark2?: string;
  spareParts3?: string;
  sparePartSerial3?: string;
  sparePartDescription3?: string;
  sparePartRemark3?: string;
  billingStatus?: string;
  invoiceNumber?: string; // Column AS: Invoice
  contractNumber?: string; // Column AT: เลขที่สัญญา
  billingOfficerName?: string; // Column AU: ชื่อเจ้าหน้าที่วางบิล
  billingOfficerPhone?: string; // Column AV: เบอร์โทร
  travelTimeStart?: string;
  travelTimeStop?: string;
  processTimeStart?: string;
  processTimeStop?: string;
  processDescription?: string;
  statusWork?: StatusWork; // Column AZ: Status Work
}

export type StatusWork =
  | ''
  | 'ดำเนินการแล้วเสร็จ / Finished'
  | 'รอเสนอราคา / Quotation'
  | 'รออะไหล่ / Waiting For Spae Part';

export const STATUS_WORK_OPTIONS: Exclude<StatusWork, ''>[] = [
  'ดำเนินการแล้วเสร็จ / Finished',
  'รอเสนอราคา / Quotation',
  'รออะไหล่ / Waiting For Spae Part'
];

export const STATUS_WORK_FINISHED_CONFIRM_TEXT =
  'ข้าพเจ้าได้ตรวจสอบงานข้างต้นแล้วสามารถใช้งานได้เป็นปกติ';

export interface LineConfig {
  channelAccessToken: string;
  userId: string;
  notifyToken: string;
  isEnabled: boolean;
}

export interface SystemSettings {
  spreadsheetId: string | null;
  pmSpreadsheetId?: string | null;
  cmOnCallSpreadsheetId?: string | null;
  gasWebAppUrl?: string | null;
  drivePdfFolderId?: string | null;
  lineConfig: LineConfig;
  engineers: string[];
  engineerEmails?: Record<string, string>;
  hospitals: string[];
  equipments: string[];
  products: string[];
  pmAssignments?: Record<string, string>;
}

export type UserPrivilege = 'admin' | 'executive';

export interface AuthenticatedEngineer {
  engineerName: string;
  email: string;
  privilege: UserPrivilege;
  needsPinChange?: boolean;
}

export interface CMStatusRecord {
  dateTime?: string;
  hospital: string;
  namecontract: string;
  phonecontract: string;
  equipment: string;
  problem: string;
  image: string; // url
  status?: string;
  warranty?: string;
  reportDate?: string;
  engineer?: string;
  serialNumber?: string;
  ibDate?: string;
  expiryDate?: string;
  rowIndex?: number;
}

export interface PMScheduleItem {
  sheetName: string;
  hospitalName: string;
  sn: string;
  model: string;
  iteration: string;
  pmTimesTotal?: string; // The text found in the month cell, e.g. "1", "2", "IB"
  warrantyType: string;
  paymentCondition: string; // Remark column
  warrantyPeriod?: string;
  warrantyExpiry?: string;
  month: string; // e.g. "Jan", "Feb"
  year: string; // e.g. "2026"
  equipmentCategory?: "C-Arm" | "Ultrasound" | "Other";
  region?: string;
}

export interface PMFleetSheetStat {
  sheetName: string;
  category: 'C-Arm' | 'Ultrasound';
  planGroup: 'Warranty' | 'Contract';
  totalMachines: number;
  activeMachines: number;
  expiredMachines: number;
}

export type PMFleetLifecycleStatus =
  | 'active_warranty'
  | 'warranty_to_contract_active'
  | 'warranty_to_contract_expired'
  | 'warranty_not_renewed'
  | 'direct_contract_active'
  | 'direct_contract_expired';

export interface PMFleetMachineDetail {
  sn: string;
  normSn: string;
  hospitalName: string;
  model: string;
  category: 'C-Arm' | 'Ultrasound';
  region: string;
  lifecycleStatus: PMFleetLifecycleStatus;
  inWarrantySheet: boolean;
  inContractSheet: boolean;
  hasActiveWarranty: boolean;
  hasActiveContract: boolean;
  lastWarrantyPmLabel?: string;
  lastContractPmLabel?: string;
  lastActivePmLabel?: string;
  monthsUntilExpiry: number | null;
  warrantyExpiryText?: string;
  warrantyTypeText?: string;
  paymentConditionText?: string;
}

export interface PMFleetConversionBreakdown {
  warrantyOriginTotal: number;
  stillInWarranty: number;
  warrantyEndedTotal: number;
  convertedToContract: number;
  convertedActiveContract: number;
  convertedExpiredContract: number;
  notRenewed: number;
  conversionRatePct: number;
  directContractTotal: number;
  directContractActive: number;
  directContractExpired: number;
}

export interface PMFleetRegionStat {
  region: string;
  total: number;
  active: number;
  warrantyEnded: number;
  convertedToContract: number;
  notRenewed: number;
  conversionRatePct: number;
}

export interface PMFleetModelStat {
  model: string;
  category: 'C-Arm' | 'Ultrasound';
  total: number;
  active: number;
  convertedToContract: number;
  notRenewed: number;
  conversionRatePct: number;
}

export interface PMFleetSummary {
  asOfLabel: string;
  totalMachines: number;
  totalCArm: number;
  totalUltrasound: number;
  activeTotal: number;
  activeCArm: number;
  activeUltrasound: number;
  activeWarrantyTotal: number;
  activeWarrantyCArm: number;
  activeWarrantyUltrasound: number;
  activeContractTotal: number;
  activeContractCArm: number;
  activeContractUltrasound: number;
  expiredTotal: number;
  expiredCArm: number;
  expiredUltrasound: number;
  bySheet: PMFleetSheetStat[];
  totalRowsScanned: number;
  deduplicatedRowsCount: number;
  missingSnRowsCount: number;
  conversion: {
    all: PMFleetConversionBreakdown;
    cArm: PMFleetConversionBreakdown;
    ultrasound: PMFleetConversionBreakdown;
  };
  upcomingExpiry: {
    within3Months: { total: number; warranty: number; contract: number; cArm: number; ultrasound: number };
    within4To6Months: { total: number; warranty: number; contract: number; cArm: number; ultrasound: number };
  };
  byRegion: PMFleetRegionStat[];
  topModels: PMFleetModelStat[];
  machines: PMFleetMachineDetail[];
}


export interface DispatchRecord {
  id: string;
  date: string;
  engineer: string;
  taskTitle: string;
  location: string;
  remark: string;
  status: 'Pending' | 'Completed' | 'Cancelled';
  rowIndex?: number;
}

export interface IRRSRecord {
  irrsId: string;
  day: string;
  time: string;
  sparepart: string;
  hospital: string;
  product: 'C-ARM' | 'Ultrasound' | string;
  equipment: string;
  serial: string;
  waybill: string;
  engineer: string;
  dayreturn: string;
  qr: string;
  rowIndex?: number;
}

export interface SoftwareDownloadItem {
  fileName: string;
  downloadLink: string;
  rowIndex: number;
}
