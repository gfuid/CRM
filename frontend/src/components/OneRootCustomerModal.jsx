import React, { useState, useEffect, useMemo } from 'react';
import PhoneInputWithCountry from './PhoneInputWithCountry';
import { api } from '../services/api';
import { ownerOnly } from './OwnerOnlyPopup';
import {
  X,
  Clock,
  Building2,
  User,
  Phone,
  Mail,
  Plus,
  MessageCircle,
  Globe,
  Tag,
  DollarSign,
  Ship,
  FileText,
  Upload,
  Trash2,
  Check,
  AlertCircle,
  Calendar,
  CalendarDays,
  Target,
  MessageSquare,
  Lock
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { PIPELINE_STAGES, LEAD_SOURCES, withCurrent, useLeadOptions, runOnEnter, toTimeInputValue, LEAD_PRIORITIES, leadPriority } from '../data/leadOptions';

// Older leads may still carry these turmeric-only values. They are kept, just no longer asked for every product.
const LEGACY_SPEC_LABELS = {
  material_type: 'Material type',
  polish_level: 'Polish level',
  min_curcumin: 'Min curcumin %',
  cultivation_method: 'Cultivation method',
};

const ACTIVITIES = [
  'Call initiated',
  'Email',
  'WhatsApp text/Zalo',
  'Response',
  'Meeting',
  'Price discussion',
  'Payment discussion',
  'Sample discussion',
  'Sample sent',
  'Negotiation',
  'Sent quotations',
  'Email reply',
  'Follow up calls'
];



export default function OneRootCustomerModal(props) {
  if (!props.isOpen || !props.lead) return null;
  return <OneRootCustomerModalContent {...props} />;
}

function OneRootCustomerModalContent({ isOpen, onClose, lead, onSave, onDelete, onRemarkSaved }) {
  const { isOwner, profile, getTeamMembers } = useAuth();

  // Form states
  const [type, setType] = useState(lead.type || 'Export');
  const [companyName, setCompanyName] = useState(lead.name || lead.company_name || '');
  const [contactName, setContactName] = useState(
    lead.contact_person === '—' ? '' : lead.contact_person || ''
  );
  const [phone, setPhone] = useState(lead.phone || '');
  const [email, setEmail] = useState(lead.email || '');
  const [designation, setDesignation] = useState(lead.designation || '');
  const [linkedin, setLinkedin] = useState(lead.linkedin || '');
  const [whatsapp, setWhatsapp] = useState(lead.whatsapp || lead.phone || '');
  const [website, setWebsite] = useState(lead.website || '');
  const [country, setCountry] = useState(lead.country || '');
  const [leadSource, setLeadSource] = useState(lead.source || '');
  const [address, setAddress] = useState(lead.address || '');
  const [stateName, setStateName] = useState(lead.state || '');
  const [city, setCity] = useState(lead.city || '');
  const [pincode, setPincode] = useState(lead.pincode || '');

  // Profile
  const [creditRating, setCreditRating] = useState(lead.credit_rating || '');
  const [priority, setPriority] = useState(leadPriority(lead));
  const [turnover, setTurnover] = useState(lead.turnover || '');
  const [sourcingRegion, setSourcingRegion] = useState(lead.sourcing_region || '');
  const [legacyIndustry, setLegacyIndustry] = useState(
    lead.legacy_industry_type || lead.industry_type || ''
  );

  // Products
  // Same company-wide list as the Add Lead form (saved on the server)
  const { commodities: companyCommodities, specFields, saveOptions } = useLeadOptions(isOwner);
  const commoditiesList = useMemo(() => {
    const list = [...companyCommodities];
    const own = Array.isArray(lead.products) && lead.products.length > 0
      ? lead.products
      : (lead.product ? String(lead.product).split(',').map((p) => p.trim()) : []);
    own.forEach((p) => { if (p && !list.includes(p)) list.push(p); });
    return list;
  }, [companyCommodities, lead.products, lead.product]);
  const [selectedProducts, setSelectedProducts] = useState(
    Array.isArray(lead.products) && lead.products.length > 0
      ? lead.products
      : (lead.product ? [lead.product] : [])
  );
  const [quantity, setQuantity] = useState(lead.quantity || 0);
  const [quantityUnit, setQuantityUnit] = useState(lead.quantity_unit || (Number(lead.quantity) >= 1000 ? 'kg' : 'MT'));
  const [price, setPrice] = useState(lead.price || 0);

  // Export Requirements
  const [reqIndustryList, setReqIndustryList] = useState([
    'Animal Feed & Poultry',
    'Food Processing',
    'Pharma / Extraction',
    'Agro Commodity Trading',
    'Wholesale Commodity Trade'
  ]);
  const [reqIndustry, setReqIndustry] = useState(lead.export_requirements?.industry_type || '');
  // Specification values for this lead, keyed by the owner's own field names (e.g. Protein %, Moisture %)
  const [customSpecs, setCustomSpecs] = useState(() => {
    const saved = lead.export_requirements?.custom_specs;
    return saved && typeof saved === 'object' && !Array.isArray(saved) ? { ...saved } : {};
  });
  const specFieldList = useMemo(() => {
    const list = [...specFields];
    Object.keys(customSpecs).forEach((k) => { if (customSpecs[k] && !list.includes(k)) list.push(k); });
    return list;
  }, [specFields, customSpecs]);
  const legacySpecs = Object.keys(LEGACY_SPEC_LABELS)
    .filter((k) => lead.export_requirements?.[k])
    .map((k) => `${LEGACY_SPEC_LABELS[k]}: ${lead.export_requirements[k]}`);
  const [preferredOrigin, setPreferredOrigin] = useState(lead.export_requirements?.preferred_origin || '');
  const [quantityNeeded, setQuantityNeeded] = useState(lead.export_requirements?.quantity_needed_kg || '');
  const [maxPrice, setMaxPrice] = useState(lead.export_requirements?.max_price_inr || '');
  const [incoterm, setIncoterm] = useState(lead.export_requirements?.incoterm || '');
  const [portDelivery, setPortDelivery] = useState(lead.export_requirements?.port_delivery || '');
  const [paymentDays, setPaymentDays] = useState(lead.export_requirements?.payment_days || '');

  // Assignment & Status
  const [assignedTo, setAssignedTo] = useState(lead.assigned_to || '');
  const [status, setStatus] = useState(lead.stage || lead.status || 'Requirement Understood');
  const [teamReps, setTeamReps] = useState([]);

  useEffect(() => {
    if (getTeamMembers) {
      getTeamMembers()
        .then((res) => {
          if (Array.isArray(res)) {
            setTeamReps(
              res
                .filter((u) => u && u.id && u.name && !String(u.name).startsWith('usr_'))
                .map((u) => ({ id: u.id, name: u.name.trim() }))
            );
          }
        })
        .catch(() => {});
    }
  }, [getTeamMembers]);

  // Options are { id, name }: the lead is assigned by user id, never by name
  const availableReps = useMemo(() => {
    const map = new Map();
    if (profile?.id) map.set(profile.id, { id: profile.id, name: `${profile.name || 'You'}${isOwner ? ' (Owner)' : ''}` });
    teamReps.forEach((r) => { if (!map.has(r.id)) map.set(r.id, r); });
    if (assignedTo && !map.has(assignedTo)) {
      map.set(assignedTo, { id: assignedTo, name: lead.agent_name && !String(lead.agent_name).startsWith('usr_') ? lead.agent_name : 'Current assignee' });
    }
    return Array.from(map.values());
  }, [teamReps, profile, assignedTo, isOwner, lead.agent_name]);

  // Daily Activity
  const [activeChecks, setActiveChecks] = useState([]);
  const [activityNote, setActivityNote] = useState('');

  // Follow-up & Dual Remarks (Current vs. Future)
  const [followUpDate, setFollowUpDate] = useState(lead.follow_up_date || '');
  const [followUpTime, setFollowUpTime] = useState(toTimeInputValue(lead.follow_up_time || lead.time));
  // The remark boxes start empty: earlier remarks are in the history below, a new one is added with Enter
  const [todayRemarks, setTodayRemarks] = useState('');
  const [nextFollowUpAction, setNextFollowUpAction] = useState('');
  const [previousRemarks, setPreviousRemarks] = useState(
    Array.isArray(lead.previous_remarks) && lead.previous_remarks.length > 0
      ? lead.previous_remarks
      : []
  );

  // Sync state if lead prop changes
  useEffect(() => {
    if (lead) {
      setFollowUpDate(lead.follow_up_date || '');
      setTodayRemarks('');
      setNextFollowUpAction('');
      if (Array.isArray(lead.previous_remarks)) {
        setPreviousRemarks(lead.previous_remarks);
      }
    }
  }, [lead]);

  // Documents
  const [documents, setDocuments] = useState(lead.documents || []);
  const [docName, setDocName] = useState('');
  const [docUrl, setDocUrl] = useState('');

  const toggleProduct = (prod) => {
    if (selectedProducts.includes(prod)) {
      setSelectedProducts(selectedProducts.filter((p) => p !== prod));
    } else {
      setSelectedProducts([...selectedProducts, prod]);
    }
  };

  const toggleActivity = (act) => {
    if (activeChecks.includes(act)) {
      setActiveChecks(activeChecks.filter((a) => a !== act));
    } else {
      setActiveChecks([...activeChecks, act]);
    }
  };

  // Activity history for this lead (what was ticked + the note, newest first)
  const [activityHistory, setActivityHistory] = useState([]);
  const [isSaving, setIsSaving] = useState(false);
  useEffect(() => {
    let alive = true;
    api.getActivities({ lead_id: lead.id })
      .then((res) => {
        if (alive && Array.isArray(res?.data)) setActivityHistory(res.data.filter((a) => !a.system));
      })
      .catch(() => {});
    return () => { alive = false; };
  }, [lead.id]);

  // Enter in a note / remark box saves ONLY that note and lists it below; the popup stays open.
  // Everything else on the lead is saved with the "Save changes" button.
  const saveActivityOnly = async () => {
    const note = activityNote.trim();
    if (isSaving || (activeChecks.length === 0 && !note)) return;
    setIsSaving(true);
    try {
      const titles = activeChecks.length > 0 ? activeChecks : ['Note'];
      const created = [];
      for (const title of titles) {
        const res = await api.createActivity({ type: 'note', title, description: note, lead_id: lead.id });
        if (res?.data) created.push({ ...res.data, user_name: profile?.name || 'You' });
      }
      setActivityHistory((prev) => [...created.reverse(), ...prev]);
      setActiveChecks([]);
      setActivityNote('');
    } catch (err) {
      alert(err?.message || 'The activity could not be saved. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };
  const saveRemarkOnly = async () => {
    const today = todayRemarks.trim();
    const planned = nextFollowUpAction.trim();
    if (isSaving || (!today && !planned)) return;
    if (!followUpDate) { alert('Please select the next follow-up date first.'); return; }
    setIsSaving(true);
    try {
      const changes = {
        ...(today ? { today_remarks: today } : {}),
        ...(planned ? { next_follow_up_action: planned } : {}),
      };
      if (followUpDate !== (lead.follow_up_date || '')) changes.follow_up_date = followUpDate;
      const res = await api.updateLead(lead.id, changes);
      const fresh = res?.data;
      if (fresh && Array.isArray(fresh.previous_remarks)) setPreviousRemarks(fresh.previous_remarks);
      if (fresh?.id && onRemarkSaved) onRemarkSaved(fresh);
      setTodayRemarks('');
      setNextFollowUpAction('');
    } catch (err) {
      alert(err?.message || 'The remark could not be saved. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  // Owner: add / remove a product or a specification field for the whole company
  const addCompanyProduct = async () => {
    const trimmed = (prompt('Enter custom commodity / product name:') || '').trim();
    if (!trimmed) return;
    try {
      if (!companyCommodities.some((p) => p.toLowerCase() === trimmed.toLowerCase())) {
        await saveOptions({ commodities: [...companyCommodities, trimmed] });
      }
      setSelectedProducts((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
    } catch (err) {
      alert(err?.message || 'The product could not be saved. Please try again.');
    }
  };
  const addSpecField = async () => {
    const trimmed = (prompt('Name of the specification (e.g. Protein %, Moisture %, Aflatoxin, Fibre %):') || '').trim();
    if (!trimmed || specFields.some((f) => f.toLowerCase() === trimmed.toLowerCase())) return;
    try {
      await saveOptions({ spec_fields: [...specFields, trimmed] });
    } catch (err) {
      alert(err?.message || 'The specification could not be saved. Please try again.');
    }
  };
  const removeSpecField = async (field) => {
    if (!window.confirm(`Remove "${field}" from the specification list for your whole company? Values already saved on leads are kept.`)) return;
    try {
      await saveOptions({ spec_fields: specFields.filter((f) => f !== field) });
    } catch (err) {
      alert(err?.message || 'The specification could not be removed. Please try again.');
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (isSaving) return;

    // Daily activity is saved on its own (it is not part of the lead fields)
    const note = activityNote.trim();
    if (activeChecks.length > 0 || note) {
      setIsSaving(true);
      try {
        const titles = activeChecks.length > 0 ? activeChecks : ['Note'];
        for (const title of titles) {
          await api.createActivity({ type: 'note', title, description: note, lead_id: lead.id });
        }
      } catch (err) {
        setIsSaving(false);
        alert(err?.message || 'The activity could not be saved. Please try again.');
        return;
      }
      setIsSaving(false);
    }

    let updatedRemarks = [...previousRemarks];
    const hasToday = todayRemarks && todayRemarks.trim().length > 0;
    const hasFuture = nextFollowUpAction && nextFollowUpAction.trim().length > 0;

    if (hasToday || hasFuture) {
      const now = new Date();
      const formattedTimestamp = now.toLocaleString('en-US');
      const formattedDate = now.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });

      const entryText = [
        hasToday ? `[Today's Interaction]: ${todayRemarks.trim()}` : null,
        hasFuture ? `[Planned Action on ${followUpDate} at ${followUpTime || '10:00'}]: ${nextFollowUpAction.trim()}` : null,
      ].filter(Boolean).join(' | ');

      updatedRemarks.unshift({
        today_remark: todayRemarks.trim(),
        planned_action: nextFollowUpAction.trim(),
        text: entryText,
        remark: entryText,
        follow_up_date: followUpDate,
        follow_up_time: followUpTime || '10:00',
        timestamp: formattedTimestamp,
        date: formattedDate,
        author: assignedTo || 'User',
      });
    }

    const compositeNotes = [
      hasToday ? `[Today's Interaction]: ${todayRemarks.trim()}` : null,
      hasFuture ? `[Planned Action on ${followUpDate} at ${followUpTime || '10:00'}]: ${nextFollowUpAction.trim()}` : null,
      lead.notes || null,
    ].filter(Boolean).join('\n\n') || lead.notes || '';

    const updatedLead = {
      ...lead,
      type,
      name: companyName,
      company_name: companyName,
      contact_person: contactName || '—',
      phone,
      email,
      designation,
      linkedin,
      whatsapp,
      website,
      country,
      source: leadSource,
      address,
      state: stateName.trim(),
      city: city.trim(),
      pincode: pincode.trim(),
      credit_rating: creditRating,
      priority,
      turnover,
      sourcing_region: sourcingRegion,
      legacy_industry_type: legacyIndustry,
      products: selectedProducts,
      product: selectedProducts[0] || '',
      quantity: Number(quantity) || 0,
      quantity_unit: quantityUnit || 'MT',
      price: Number(price) || 0,
      export_requirements: {
        ...(lead.export_requirements || {}),
        industry_type: reqIndustry,
        custom_specs: customSpecs,
        preferred_origin: preferredOrigin,
        quantity_needed_kg: quantityNeeded,
        quantity_unit: quantityUnit || 'MT',
        max_price_inr: maxPrice,
        incoterm,
        port_delivery: portDelivery,
        payment_days: paymentDays
      },
      assigned_to: assignedTo,
      agent_name: assignedTo,
      stage: status,
      status: status,
      lead_stage: status,
      follow_up_date: followUpDate,
      follow_up_time: followUpTime || '10:00',
      today_remarks: todayRemarks.trim() || lead.today_remarks || '',
      next_follow_up_action: nextFollowUpAction.trim() || lead.next_follow_up_action || '',
      previous_remarks: updatedRemarks,
      notes: compositeNotes,
      documents
    };

    // Only send what really changed. The server keeps remark history itself and
    // rejects staff edits to anything other than remarks, next follow-up and stage.
    const before = {
      type: lead.type || 'Export',
      name: lead.name || lead.company_name || '',
      contact_person: lead.contact_person === '—' ? '' : (lead.contact_person || ''),
      phone: lead.phone || '', email: lead.email || '', designation: lead.designation || '',
      linkedin: lead.linkedin || '', whatsapp: lead.whatsapp || lead.phone || '', website: lead.website || '',
      country: lead.country || '', source: lead.source || '', address: lead.address || '',
      state: lead.state || '', city: lead.city || '', pincode: lead.pincode || '',
      credit_rating: lead.credit_rating || '', priority: leadPriority(lead), turnover: lead.turnover || '', sourcing_region: lead.sourcing_region || '',
      legacy_industry_type: lead.legacy_industry_type || lead.industry_type || '',
      products: Array.isArray(lead.products) && lead.products.length ? lead.products : (lead.product ? [lead.product] : []),
      quantity: Number(lead.quantity) || 0, quantity_unit: lead.quantity_unit || (Number(lead.quantity) >= 1000 ? 'kg' : 'MT'),
      price: Number(lead.price) || 0, assigned_to: lead.assigned_to || '', stage: lead.stage || lead.status || 'Requirement Understood',
      follow_up_date: lead.follow_up_date || '', follow_up_time: toTimeInputValue(lead.follow_up_time || lead.time),
    };
    const after = {
      type, name: companyName, contact_person: contactName, phone, email, designation, linkedin, whatsapp, website,
      country, source: leadSource, address, state: stateName.trim(), city: city.trim(), pincode: pincode.trim(),
      credit_rating: creditRating, priority, turnover, sourcing_region: sourcingRegion,
      legacy_industry_type: legacyIndustry, products: selectedProducts, quantity: Number(quantity) || 0,
      quantity_unit: quantityUnit || 'MT', price: Number(price) || 0, assigned_to: assignedTo, stage: status,
      follow_up_date: followUpDate, follow_up_time: followUpTime || '10:00',
    };
    const changes = {};
    Object.keys(after).forEach((k) => {
      if (JSON.stringify(after[k]) !== JSON.stringify(before[k])) changes[k] = after[k];
    });
    if (changes.name !== undefined) changes.company_name = changes.name;
    if (changes.products !== undefined) changes.product = (changes.products || []).join(', ');
    const req = lead.export_requirements || {};
    const specsAfter = Object.fromEntries(
      Object.entries(customSpecs).map(([k, v]) => [k, String(v || '').trim()]).filter(([, v]) => v)
    );
    const reqAfter = { ...req, industry_type: reqIndustry, custom_specs: specsAfter, preferred_origin: preferredOrigin, quantity_needed_kg: quantityNeeded, max_price_inr: maxPrice, incoterm, port_delivery: portDelivery, payment_days: paymentDays };
    const asText = (v) => (v && typeof v === 'object' ? JSON.stringify(v) : String(v || ''));
    const reqChanged = Object.keys(reqAfter).some((k) =>
      k === 'custom_specs'
        ? JSON.stringify(specsAfter) !== JSON.stringify(req.custom_specs || {})
        : asText(reqAfter[k]) !== asText(req[k])
    );
    if (reqChanged) changes.export_requirements = reqAfter;
    if (hasToday) changes.today_remarks = todayRemarks.trim();
    if (hasFuture) changes.next_follow_up_action = nextFollowUpAction.trim();
    if (JSON.stringify(documents) !== JSON.stringify(lead.documents || [])) changes.documents = documents;

    let toSend = changes;
    if (!isOwner) {
      const allowed = ['today_remarks', 'next_follow_up_action', 'follow_up_date', 'follow_up_time', 'stage'];
      const blocked = Object.keys(changes).filter((k) => !allowed.includes(k));
      toSend = Object.fromEntries(Object.entries(changes).filter(([k]) => allowed.includes(k)));
      if (blocked.length) {
        alert('Only your company owner can change the lead details. Your remark / follow-up will be saved; ask the owner to correct the rest.');
      }
    }

    if (onSave) {
      onSave(updatedLead, toSend);
    }
    onClose();
  };

  const handleDelete = () => {
    if (!isOwner) {
      ownerOnly({ message: 'Only the owner can delete a lead.' });
      return;
    }
    if (window.confirm(`Are you sure you want to delete ${companyName}? This cannot be undone.`)) {
      if (onDelete) {
        onDelete(lead.id);
      }
      onClose();
    }
  };

  // Documents are saved as share links (Google Drive, Dropbox, OneDrive). Owner only.
  const handleAddDocLink = () => {
    const name = docName.trim();
    let url = docUrl.trim();
    if (!name || !url) { alert('Enter a document name and its share link.'); return; }
    if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
    try { new URL(url); } catch { alert('Please paste a valid link.'); return; }
    setDocuments([
      { id: 'doc_' + Date.now(), name: name.slice(0, 150), url: url.slice(0, 1000), upload_date: new Date().toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }), added_by: profile?.name || '' },
      ...documents,
    ]);
    setDocName(''); setDocUrl('');
  };


  // Header display dates
  const createdDateDisplay = lead.created_at ? `Created ${new Date(lead.created_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : '';
  const followUpFormatted = followUpDate
    ? new Date(followUpDate).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric'
      })
    : 'Not set';

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in duration-200">
      <div className="relative w-full max-w-4xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* ============================================================== */}
        {/* MODAL HEADER (Dark bar matching OneRoot Screenshot)           */}
        {/* ============================================================== */}
        <div className="bg-[#0b1329] px-6 py-4 flex items-center justify-between border-b border-slate-800 text-white shrink-0">
          <div className="flex items-center gap-3">
            <div>
              <h2 className="text-base font-bold text-white tracking-tight leading-snug">
                {companyName || lead.company_name}
              </h2>
              <p className="text-[11px] text-slate-400 font-medium">
                View &amp; edit customer &bull; {createdDateDisplay}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        {/* ============================================================== */}
        {/* SCROLLABLE FORM BODY                                          */}
        {/* ============================================================== */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-6 space-y-6">
          {/* Top Status Badges Row (Exact matching OneRoot screenshot 2) */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-700">
              <Clock size={12} className="text-slate-500" />
              <span>{createdDateDisplay}</span>
            </span>

            <span className="px-3 py-1 rounded-md text-xs font-bold bg-purple-100 text-purple-800 border border-purple-200">
              {status}
            </span>

            <span className="px-3 py-1 rounded-md text-xs font-bold bg-slate-100 text-slate-700">
              {type}
            </span>

            {legacyIndustry && (
              <span className="px-3 py-1 rounded-md text-xs font-bold bg-sky-100 text-sky-800 border border-sky-200">
                {legacyIndustry}
              </span>
            )}

            <span className="px-3 py-1 rounded-md text-xs font-bold bg-rose-100 text-rose-700 border border-rose-200">
              Follow-up: {followUpFormatted} &bull; Overdue
            </span>
          </div>

          {/* Section 1: Type * */}
          <div className="space-y-1.5">
            <label className="text-xs font-bold text-slate-700 block">
              Type <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="w-full px-3.5 py-2.5 bg-slate-50/70 border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500"
              required
            />
          </div>

          {/* Section 2: CUSTOMER DETAILS */}
          <div className="space-y-4">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              CUSTOMER DETAILS
            </h3>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-1.5">
                Company name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 shadow-2xs"
                required
              />
            </div>

            {/* CONTACT 1 Container Box */}
            <div className="p-4 rounded-xl border border-slate-200/90 bg-white space-y-3.5">
              <div className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                CONTACT 1
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">
                    Contact person
                  </label>
                  <input
                    type="text"
                    value={contactName}
                    placeholder="Contact name"
                    onChange={(e) => setContactName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50/50 border border-slate-200 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">Phone</label>
                  <PhoneInputWithCountry
                    value={phone}
                    defaultCountry={country}
                    onChange={(fullPhone) => setPhone(fullPhone)}
                    placeholder="e.g. 495 729 13 94"
                  />
                  <button
                    type="button"
                    onClick={() => alert('Additional phone line added')}
                    className="text-[11px] font-bold text-purple-600 hover:text-purple-700 mt-1 cursor-pointer block"
                  >
                    + Add another number
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">Email</label>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50/50 border border-slate-200 rounded-lg text-xs"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 block mb-1">
                    Designation
                  </label>
                  <input
                    type="text"
                    value={designation}
                    placeholder="Designation"
                    onChange={(e) => setDesignation(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50/50 border border-slate-200 rounded-lg text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">LinkedIn</label>
                <input
                  type="text"
                  value={linkedin}
                  onChange={(e) => setLinkedin(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50/50 border border-slate-200 rounded-lg text-xs"
                />
              </div>

              <div className="flex items-center gap-4 text-xs font-bold text-purple-600 pt-1">
                <button
                  type="button"
                  onClick={() => alert('Additional detail section enabled')}
                  className="hover:underline cursor-pointer"
                >
                  Add other detail
                </button>
                <button
                  type="button"
                  onClick={() => alert('New contact block added')}
                  className="hover:underline cursor-pointer"
                >
                  + Add another contact
                </button>
              </div>
            </div>

            {/* WhatsApp / Zalo */}
            <div>
              <label className="text-[11px] font-bold text-slate-600 block mb-1">
                WhatsApp / Zalo number
              </label>
              <PhoneInputWithCountry
                value={whatsapp}
                defaultCountry={country}
                onChange={(fullPhone) => setWhatsapp(fullPhone)}
                placeholder="WhatsApp / Zalo number"
              />
              <button
                type="button"
                className="text-[11px] font-bold text-purple-600 hover:text-purple-700 mt-1 cursor-pointer block"
              >
                + Add another number
              </button>
            </div>

            {/* Website */}
            <div>
              <label className="text-[11px] font-bold text-slate-600 block mb-1">Website</label>
              <input
                type="text"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
              />
            </div>

            {/* Country & Lead source */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Country <span className="text-rose-500 font-bold">*</span>
                </label>
                <input
                  type="text"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Lead source
                </label>
                <select
                  value={leadSource}
                  onChange={(e) => setLeadSource(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs"
                >
                  <option value="">Select lead source</option>
                  {withCurrent(LEAD_SOURCES, leadSource).map((s) => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
            </div>

            {/* Address */}
            <div>
              <label className="text-[11px] font-bold text-slate-600 block mb-1">Address</label>
              <textarea
                rows={2}
                value={address}
                placeholder="Office or port address..."
                onChange={(e) => setAddress(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs"
              />
            </div>

            {/* State / City / Pin code: three across when there is room, wrapping on narrow screens */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-4">
              <div className="min-w-0">
                <label className="text-[11px] font-bold text-slate-600 block mb-1">State / Province</label>
                <input type="text" maxLength={80} value={stateName} placeholder="e.g. Western Province" onChange={(e) => setStateName(e.target.value)} className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs" />
              </div>
              <div className="min-w-0">
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Area / City</label>
                <input type="text" maxLength={80} value={city} placeholder="e.g. Wattala" onChange={(e) => setCity(e.target.value)} className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs" />
              </div>
              <div className="min-w-0">
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Pin Code</label>
                <input type="text" maxLength={12} value={pincode} placeholder="e.g. 11300" onChange={(e) => setPincode(e.target.value)} className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs" />
              </div>
            </div>
          </div>

          {/* Section 3: COMPANY PROFILE */}
          <div className="space-y-4 pt-2 border-t border-slate-200">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              COMPANY PROFILE
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Credit rating
                </label>
                <select
                  value={creditRating}
                  onChange={(e) => setCreditRating(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs"
                >
                  <option value="">Select credit rating</option>
                  <option value="AAA">AAA</option>
                  <option value="AA">AA</option>
                  <option value="A">A</option>
                  <option value="BBB">BBB</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Priority
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs"
                  data-lead-priority-select
                >
                  <option value="">Select priority</option>
                  {LEAD_PRIORITIES.map((p) => <option key={p} value={p}>{p}{p === 'Priority 1' ? ' (most important)' : ''}</option>)}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Company turnover
                </label>
                <div className="flex items-center">
                  <input
                    type="text"
                    value={turnover}
                    onChange={(e) => setTurnover(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-l-xl text-xs"
                  />
                  <span className="px-3.5 py-2.5 bg-slate-100 border border-l-0 border-slate-200 rounded-r-xl text-xs font-bold text-slate-600">
                    cr
                  </span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Sourcing region
                </label>
                <input
                  type="text"
                  value={sourcingRegion}
                  placeholder="e.g. Nizamabad, Salem, Guntur"
                  onChange={(e) => setSourcingRegion(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Legacy industry type
                </label>
                <input
                  type="text"
                  value={legacyIndustry}
                  onChange={(e) => setLegacyIndustry(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-medium"
                />
              </div>
            </div>
          </div>

          {/* Section 4: PRODUCT */}
          <div className="space-y-4 pt-2 border-t border-slate-200">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              PRODUCT
            </h3>

            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-xs font-bold text-slate-700 block">
                  Products <span className="text-rose-500">*</span>
                </label>
                {isOwner ? (
                  <button
                    type="button"
                    onClick={addCompanyProduct}
                    className="text-[11px] font-bold text-purple-600 hover:text-purple-700 flex items-center gap-1 cursor-pointer"
                  >
                    <Plus size={12} /> + Add Product
                  </button>
                ) : (
                  <span className="text-[10px] text-slate-400 font-semibold flex items-center gap-1">
                    <Lock size={10} className="text-slate-400" /> Owner only
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {commoditiesList.map((commodity) => {
                  const isSelected = selectedProducts.includes(commodity);
                  return (
                    <button
                      key={commodity}
                      type="button"
                      onClick={() => toggleProduct(commodity)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-purple-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                      }`}
                    >
                      {commodity}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Volume Quantity & Unit</label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    className="flex-1 px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold"
                  />
                  <select
                    value={quantityUnit}
                    onChange={(e) => setQuantityUnit(e.target.value)}
                    className="w-32 px-2.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 cursor-pointer"
                  >
                    <option value="MT">Tonnes (MT)</option>
                    <option value="kg">Kilograms (kg)</option>
                    <option value="Quintal">Quintals (Qtl)</option>
                    <option value="lbs">Pounds (lbs)</option>
                    <option value="Containers">Containers (FCL)</option>
                    <option value="Bags">Bags (50kg)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Price ($)
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs"
                />
              </div>
            </div>
          </div>

          {/* Section 5: EXPORT REQUIREMENTS */}
          <div className="space-y-4 pt-2 border-t border-slate-200">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              EXPORT REQUIREMENTS
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-600 block">
                    Industry type
                  </label>
                  {isOwner ? (
                    <button
                      type="button"
                      onClick={() => {
                        const newInd = prompt('Enter custom industry type:');
                        if (newInd && newInd.trim()) {
                          const trimmed = newInd.trim();
                          if (!reqIndustryList.includes(trimmed)) {
                            setReqIndustryList((prev) => [...prev, trimmed]);
                          }
                          setReqIndustry(trimmed);
                        }
                      }}
                      className="text-[10px] font-bold text-purple-600 hover:text-purple-700 flex items-center gap-0.5 cursor-pointer"
                    >
                      <Plus size={10} /> + Add
                    </button>
                  ) : (
                    <span className="text-[10px] text-slate-400 font-semibold flex items-center gap-0.5">
                      <Lock size={9} className="text-slate-400" /> Owner only
                    </span>
                  )}
                </div>
                <select
                  value={reqIndustry}
                  onChange={(e) => setReqIndustry(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                >
                  <option value="">Select industry type</option>
                  {reqIndustryList.map((ind) => (
                    <option key={ind} value={ind}>{ind}</option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Preferred origin
                </label>
                <input
                  type="text"
                  placeholder="e.g. Salem, Nizamabad"
                  value={preferredOrigin}
                  onChange={(e) => setPreferredOrigin(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                />
              </div>
            </div>

            {/* Product specifications: the owner decides which fields exist (different for every commodity) */}
            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold text-slate-700">Product specifications</div>
                  <p className="text-[10px] text-slate-500 font-medium">
                    {isOwner
                      ? 'Add the specifications your products need (e.g. Protein %, Moisture %, Aflatoxin, Fibre %). They appear on every lead for your whole team.'
                      : 'Specification fields are set by your company owner.'}
                  </p>
                </div>
                {isOwner ? (
                  <button
                    type="button"
                    onClick={addSpecField}
                    className="text-[10px] font-bold text-purple-600 hover:text-purple-700 flex items-center gap-0.5 cursor-pointer shrink-0"
                  >
                    <Plus size={10} /> Add specification
                  </button>
                ) : (
                  <span className="text-[10px] text-slate-400 font-semibold flex items-center gap-0.5 shrink-0">
                    <Lock size={9} className="text-slate-400" /> Owner only
                  </span>
                )}
              </div>

              {specFieldList.length === 0 ? (
                <div className="text-[11px] text-slate-400 font-medium">
                  No specification fields yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {specFieldList.map((field) => (
                    <div key={field}>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-slate-600 block truncate">{field}</label>
                        {isOwner && specFields.includes(field) && (
                          <button
                            type="button"
                            onClick={() => removeSpecField(field)}
                            title={`Remove "${field}" from the specification list`}
                            className="p-0.5 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          >
                            <X size={11} />
                          </button>
                        )}
                      </div>
                      <input
                        type="text"
                        value={customSpecs[field] || ''}
                        onChange={(e) => setCustomSpecs((prev) => ({ ...prev, [field]: e.target.value }))}
                        className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                      />
                    </div>
                  ))}
                </div>
              )}

              {legacySpecs.length > 0 && (
                <p className="text-[10px] text-slate-500 font-medium">
                  Saved earlier on this lead: {legacySpecs.join(' · ')}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Quantity needed (kg)
                </label>
                <input
                  type="text"
                  value={quantityNeeded}
                  onChange={(e) => setQuantityNeeded(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Max price (USD)
                </label>
                <input
                  type="text"
                  value={maxPrice}
                  onChange={(e) => setMaxPrice(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Incoterm</label>
                <select
                  value={incoterm}
                  onChange={(e) => setIncoterm(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                >
                  <option value="">Select incoterm</option>
                  <option value="CIF">CIF</option>
                  <option value="FOB">FOB</option>
                  <option value="CFR">CFR</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Port delivery
                </label>
                <input
                  type="text"
                  placeholder="e.g. Hai Phong, St. Petersburg"
                  value={portDelivery}
                  onChange={(e) => setPortDelivery(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">
                  Payment days after sailing from port of loading
                </label>
                <input
                  type="text"
                  placeholder="e.g. CAD, 15 days, 30 days LC"
                  value={paymentDays}
                  onChange={(e) => setPaymentDays(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs"
                />
              </div>
            </div>
          </div>

          {/* Section 6: ASSIGNMENT */}
          <div className="space-y-4 pt-2 border-t border-slate-200">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              ASSIGNMENT
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Reassign to <span className="text-rose-500">*</span>
                </label>
                <select
                  disabled={!isOwner}
                  value={assignedTo}
                  onChange={(e) => setAssignedTo(e.target.value)}
                  className={`w-full px-3.5 py-2.5 border rounded-xl text-xs font-bold ${
                    !isOwner
                      ? 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                      : 'bg-white border-slate-200 text-slate-800'
                  }`}
                >
                  {availableReps.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <p className="text-[10px] text-slate-400 font-medium mt-1">
                  {isOwner
                    ? 'Only admins can reassign this lead to another user.'
                    : 'Reassignment is restricted to Company Owners/Admins.'}
                </p>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Status</label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800"
                >
                  {withCurrent(PIPELINE_STAGES, status).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* Section 7: DAILY ACTIVITY */}
          <div className="space-y-4 pt-2 border-t border-slate-200">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              DAILY ACTIVITY
            </h3>

            <div>
              <label className="text-xs font-bold text-slate-700 block mb-2">
                Select activities
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {ACTIVITIES.map((act) => {
                  const isChecked = activeChecks.includes(act);
                  return (
                    <button
                      key={act}
                      type="button"
                      onClick={() => toggleActivity(act)}
                      className={`flex items-center gap-2 p-2.5 rounded-xl border text-xs font-medium text-left transition-all cursor-pointer ${
                        isChecked
                          ? 'bg-purple-50 border-purple-300 text-purple-900 font-bold'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <div
                        className={`w-4 h-4 rounded-md border flex items-center justify-center ${
                          isChecked
                            ? 'bg-purple-600 border-purple-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isChecked && <Check size={11} strokeWidth={3} />}
                      </div>
                      <span className="truncate">{act}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-bold text-slate-600 block mb-1">
                Activity note
              </label>
              <textarea
                rows={2}
                placeholder="Write what happened with this lead…"
                value={activityNote}
                onChange={(e) => setActivityNote(e.target.value)}
                onKeyDown={runOnEnter(saveActivityOnly)}
                className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs"
              />
              <p className="text-[10px] text-slate-400 font-medium mt-1">
                What you did today (call, email, sample&hellip;). Press Enter to save it in the activity history below (Shift+Enter = new line).
              </p>
            </div>
          </div>

          {/* Section 8: ACTIVITY HISTORY */}
          <div className="space-y-2 pt-2 border-t border-slate-200">
            <h3 className="text-[11px] font-black uppercase tracking-wider text-slate-400">
              ACTIVITY HISTORY ({activityHistory.length})
            </h3>
            {activityHistory.length === 0 ? (
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-500 font-medium">
                No activity saved yet. The first one you save will appear here.
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 space-y-2 max-h-56 overflow-y-auto">
                {activityHistory.map((act) => (
                  <div key={act.id} className="p-2.5 rounded-lg bg-white border border-slate-200 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-purple-800 bg-purple-50 border border-purple-200 px-2 py-0.5 rounded-md text-[10px]">
                        {act.title}
                      </span>
                      <span className="text-[10px] text-slate-400 font-semibold">
                        {act.user_name || 'Team member'} &bull; {new Date(act.timestamp || act.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    {act.description && (
                      <p className="text-slate-700 font-medium whitespace-pre-wrap">{act.description}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Section 9: FOLLOW-UP & SEPARATE REMARKS (Current vs. Future) */}
          <div className="space-y-4 pt-3 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-6 h-6 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-bold text-xs">
                  <CalendarDays size={13} />
                </div>
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-800">
                    Follow-up Schedule & Remarks
                  </h3>
                  <p className="text-[10px] text-slate-500 font-medium">
                    Separate logs for today's interaction vs. planned action for the future follow-up
                  </p>
                </div>
              </div>
              <div className="text-[11px] font-bold text-purple-700 bg-purple-50 px-2.5 py-1 rounded-lg border border-purple-200">
                Next Follow-up: {followUpDate || 'Not set'}
              </div>
            </div>

            {/* Follow-up Date & Call Timing Inputs */}
            <div className="bg-slate-50/70 p-3.5 rounded-xl border border-slate-200/80">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1.5 flex items-center gap-1.5">
                    <Calendar size={13} className="text-purple-600" />
                    <span>Next Follow-up Date <span className="text-rose-500 font-bold">* (Mandatory)</span></span>
                  </label>
                  <input
                    type="date"
                    required
                    value={followUpDate}
                    onChange={(e) => setFollowUpDate(e.target.value)}
                    className="block w-full min-w-0 max-w-full h-[40px] box-border appearance-none text-left [&::-webkit-date-and-time-value]:text-left px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 shadow-2xs"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1.5 flex items-center gap-1.5">
                    <Clock size={13} className="text-purple-600" />
                    <span>Call Timing / Scheduled Time <span className="text-rose-500 font-bold">* (Mandatory)</span></span>
                  </label>
                  <input
                    type="time"
                    required
                    value={followUpTime || '10:00'}
                    onChange={(e) => setFollowUpTime(e.target.value)}
                    className="block w-full min-w-0 max-w-full h-[40px] box-border appearance-none text-left [&::-webkit-date-and-time-value]:text-left px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 shadow-2xs"
                  />
                </div>
              </div>
              <p className="text-[10px] text-slate-400 font-medium mt-1.5">
                Changing the follow-up date counts once per lead per day in Outreach.
              </p>
            </div>

            {/* Two Separate Text/Remark Fields */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Field 1: Remarks/notes for today's interaction */}
              <div className="p-3.5 rounded-xl border border-blue-200/80 bg-blue-50/30 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-blue-950 flex items-center gap-1.5">
                    <MessageCircle size={13} className="text-blue-600" />
                    <span>Remarks / Notes for Today's Interaction</span>
                  </label>
                  <span className="text-[10px] font-bold text-blue-700 bg-blue-100/70 px-2 py-0.5 rounded-full">
                    Today's Log
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 font-medium">
                  What was discussed, agreed, or discovered during today's call or meeting with this client.
                </p>
                <textarea
                  rows={3}
                  placeholder="e.g. Called client today. Discussed 50 MT double-polish turmeric specs and CAD payment terms. Client requested updated CIF quote..."
                  value={todayRemarks}
                  onChange={(e) => setTodayRemarks(e.target.value)}
                  onKeyDown={runOnEnter(saveRemarkOnly)}
                  className="w-full px-3.5 py-2.5 bg-white border border-blue-200 rounded-xl text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 shadow-2xs"
                />
              </div>

              {/* Field 2: Planned action/remarks for the future follow-up date */}
              <div className="p-3.5 rounded-xl border border-purple-200/80 bg-purple-50/30 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-purple-950 flex items-center gap-1.5">
                    <Target size={13} className="text-purple-600" />
                    <span>Planned Action / Remarks for Future Date</span>
                  </label>
                  <span className="text-[10px] font-bold text-purple-700 bg-purple-100/70 px-2 py-0.5 rounded-full">
                    {followUpDate ? `For ${followUpDate}` : 'Future Task'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 font-medium">
                  Dedicated task or action item that must be executed on that specific scheduled future date.
                </p>
                <textarea
                  rows={3}
                  placeholder="e.g. Share revised proforma invoice with 3.5% curcumin certificate, follow up on draft LC approval with procurement head..."
                  value={nextFollowUpAction}
                  onChange={(e) => setNextFollowUpAction(e.target.value)}
                  onKeyDown={runOnEnter(saveRemarkOnly)}
                  className="w-full px-3.5 py-2.5 bg-white border border-purple-200 rounded-xl text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500/20 focus:border-purple-500 shadow-2xs"
                />
              </div>
            </div>
          </div>

          {/* Section 10: PREVIOUS REMARKS & FOLLOW-UP HISTORY */}
          <div className="space-y-2.5 pt-3 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-purple-700">
                <MessageSquare size={14} className="text-purple-600" />
                <span>Follow-up & Remarks History ({previousRemarks.length})</span>
              </div>
              <span className="text-[10px] font-medium text-slate-400">
                Chronological timeline of interactions & scheduled plans
              </span>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 space-y-3 max-h-64 overflow-y-auto">
              {previousRemarks.length === 0 ? (
                <div className="text-center py-4 text-xs text-slate-400 font-medium">
                  No previous remarks recorded yet.
                </div>
              ) : (
                previousRemarks.map((rem, idx) => {
                  const hasSplit = rem.today_remark || rem.planned_action;
                  return (
                    <div
                      key={idx}
                      className="p-3 rounded-xl border border-slate-200 bg-white shadow-2xs space-y-2 text-xs"
                    >
                      {/* Meta header */}
                      <div className="flex items-center justify-between text-[10px] text-slate-400 font-semibold border-b border-slate-100 pb-1.5">
                        <span className="text-slate-700 font-bold">
                          {rem.author || 'Team member'}
                        </span>
                        <div className="flex items-center gap-2">
                          {rem.follow_up_date && (
                            <span className="text-purple-700 font-bold bg-purple-50 px-2 py-0.5 rounded border border-purple-200/60">
                              📅 Target: {rem.follow_up_date}
                            </span>
                          )}
                          <span>{rem.timestamp || rem.date}</span>
                        </div>
                      </div>

                      {hasSplit ? (
                        <div className="space-y-1.5 pt-0.5">
                          {rem.today_remark && (
                            <div className="p-2 rounded-lg bg-blue-50/60 border border-blue-100 text-slate-800">
                              <span className="font-bold text-blue-900 block text-[10px] uppercase tracking-wider mb-0.5">
                                💬 Today's Interaction Notes
                              </span>
                              <p className="text-slate-800 font-medium text-xs whitespace-pre-wrap">
                                {rem.today_remark}
                              </p>
                            </div>
                          )}
                          {rem.planned_action && (
                            <div className="p-2 rounded-lg bg-purple-50/60 border border-purple-100 text-slate-800">
                              <span className="font-bold text-purple-900 block text-[10px] uppercase tracking-wider mb-0.5">
                                🎯 Planned Action for {rem.follow_up_date || 'Future Follow-up'}
                              </span>
                              <p className="text-slate-800 font-medium text-xs whitespace-pre-wrap">
                                {rem.planned_action}
                              </p>
                            </div>
                          )}
                        </div>
                      ) : (
                        <p className="text-slate-800 font-medium text-xs whitespace-pre-wrap">
                          {rem.text || rem.remark}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Section 11: Save Changes Button */}
          <div className="pt-2">
            <button
              type="submit"
              disabled={isSaving}
              className="w-full py-3.5 rounded-xl bg-purple-600 hover:bg-purple-700 active:bg-purple-800 text-white font-bold text-xs shadow-md shadow-purple-600/25 transition-all cursor-pointer disabled:opacity-60"
            >
              {isSaving ? 'Saving…' : 'Save changes'}
            </button>
            <p className="text-[10px] text-slate-400 font-medium mt-1.5 text-center">
              In the note and remark boxes, Enter saves just that note below and keeps this window open (Shift+Enter = new line). All other changes are saved with this button.
            </p>
          </div>

          {/* Section 12: Delete Lead Action */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-200">
            <p className="text-xs text-slate-500 font-medium">
              Deleting removes this lead for everyone and cannot be undone.
            </p>

            {isOwner ? (
              <button
                type="button"
                onClick={handleDelete}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold transition-colors cursor-pointer"
              >
                <Trash2 size={14} />
                <span>Delete lead</span>
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-500 text-xs font-semibold">
                <Lock size={12} className="text-slate-400" />
                <span>Owner Only &bull; Deletion Locked</span>
              </div>
            )}
          </div>

          {/* Section 13: DOCUMENTS (matching screenshot 1) */}
          <div className="p-4 rounded-xl border border-slate-200/90 bg-slate-50/50 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <FileText size={15} className="text-slate-500" />
                <span>Documents</span>
              </div>

            </div>

            <p className="text-[11px] text-slate-400 font-medium">
              Save the share link of a file from Google Drive, Dropbox or OneDrive
            </p>

            {isOwner && (
              <div className="flex flex-col sm:flex-row gap-2">
                <input type="text" value={docName} onChange={(e) => setDocName(e.target.value)} placeholder="Document name"
                  className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20" />
                <input type="url" value={docUrl} onChange={(e) => setDocUrl(e.target.value)} placeholder="Paste share link"
                  className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-purple-500/20" />
                <button
                  type="button"
                  onClick={handleAddDocLink}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-[11px] font-bold transition-all shadow-2xs cursor-pointer shrink-0"
                >
                  <Upload size={12} />
                  <span>Add</span>
                </button>
              </div>
            )}

            {documents.length === 0 ? (
              <p className="text-xs text-slate-400 font-medium">No documents added yet.</p>
            ) : (
              <div className="space-y-1.5 pt-1">
                {documents.map((doc, idx) => (
                  <div
                    key={idx}
                    className="flex items-center justify-between p-2 rounded-lg bg-white border border-slate-200 text-xs font-medium text-slate-700"
                  >
                    {doc.url ? (
                      <a href={doc.url} target="_blank" rel="noopener noreferrer" className="text-purple-700 hover:underline truncate">{doc.name}</a>
                    ) : (
                      <span className="truncate">{doc.name}</span>
                    )}
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="text-[10px] text-slate-400">{doc.url ? 'Link' : (doc.size || '')}</span>
                      {isOwner && (
                        <button type="button" onClick={() => setDocuments(documents.filter((_, i) => i !== idx))} className="text-[10px] font-bold text-rose-600 hover:underline cursor-pointer">Remove</button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
