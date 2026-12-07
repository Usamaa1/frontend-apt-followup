import React, { useState, useEffect, useMemo } from 'react';
import api from '../utils/api'; // Adjust if your axios helper is in '../api' or '../services/api'
import { generateMonthWeekDates } from '../utils/scheduleDates';

const MEDIUM_OPTIONS = [
  'Already Informed',
  'Phone Call',
  'WhatsApp Message',
  'Parent Call',
  'No Response',
  'Left Batch',
];

const ATTENDANCE_CYCLE = ['', 'A', 'P'];

const getCurrentMonthStr = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
};

const formatColumnDate = (isoStr) => {
  if (!isoStr || !isoStr.includes('-')) return '--';
  const [, mm, dd] = isoStr.split('-');
  return `${dd}-${mm}`;
};

export default function FollowUpPage({ user }) {
  const initialMonth = getCurrentMonthStr();
  const [selectedMonth, setSelectedMonth] = useState(initialMonth);
  const [monthStartDate, setMonthStartDate] = useState(`${initialMonth}-01`);
  const [selectedWeek, setSelectedWeek] = useState(1);

  const [activeFaculty, setActiveFaculty] = useState(null);
  const [activeFacultyId, setActiveFacultyId] = useState(user?._id || '');
  const [facultyTabs, setFacultyTabs] = useState([]);
  const [batchSections, setBatchSections] = useState([]);
  const [facultyPhones, setFacultyPhones] = useState([]);

  const [searchQueries, setSearchQueries] = useState({});
  const [activeDropdownRow, setActiveDropdownRow] = useState(null);

  const [loading, setLoading] = useState(false);
  const [savingRowId, setSavingRowId] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Local instant schedule calculation (matches server getWeekClassDates)
  const weekSchedule = useMemo(
    () => generateMonthWeekDates(selectedMonth, monthStartDate),
    [selectedMonth, monthStartDate]
  );

  const handleMonthChange = (newMonth) => {
    if (!newMonth) return;
    setSelectedMonth(newMonth);
    setMonthStartDate(`${newMonth}-01`);
  };

  // Load faculty phone list from settings once
  useEffect(() => {
    api
      .get('/settings')
      .then((res) => {
        const phones =
          res.data?.facultyPhones || res.data?.phoneNumbers || [];
        setFacultyPhones(phones);
      })
      .catch(() => {});
  }, []);

  // Load workspace whenever month, week, startDate, or faculty tab changes
  useEffect(() => {
    fetchWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMonth, selectedWeek, monthStartDate, activeFacultyId]);

  const fetchWorkspace = async () => {
    setLoading(true);
    try {
      const res = await api.get('/followup/workspace', {
        params: {
          month: selectedMonth,
          week: selectedWeek,
          startDate: monthStartDate,
          ...(activeFacultyId ? { facultyId: activeFacultyId } : {}),
        },
      });

      setActiveFaculty(res.data?.activeFaculty || null);
      if (!activeFacultyId && res.data?.activeFaculty?._id) {
        setActiveFacultyId(res.data.activeFaculty._id);
      }
      setFacultyTabs(res.data?.facultyTabs || []);
      setBatchSections(res.data?.batchSections || []);
    } catch (err) {
      console.error('Workspace fetch error:', err);
      showToast(
        err.response?.data?.message || 'Failed to load follow-up workspace',
        'error'
      );
    } finally {
      setLoading(false);
    }
  };

  const patchRowState = (batchId, rowId, updater) => {
    setBatchSections((prev) =>
      prev.map((sec) => {
        if (sec.batch._id !== batchId) return sec;
        return {
          ...sec,
          rows: sec.rows.map((r) => (r._id === rowId ? updater(r) : r)),
        };
      })
    );
  };

  const saveRowPatch = async (batchId, rowId, payload) => {
    setSavingRowId(rowId);
    try {
      const res = await api.patch(`/followup/rows/${rowId}`, payload);
      if (res.data?.row) {
        patchRowState(batchId, rowId, () => res.data.row);
      }
    } catch (err) {
      console.error('Row update error:', err);
      showToast(
        err.response?.data?.message || 'Failed to save changes',
        'error'
      );
    } finally {
      setSavingRowId(null);
    }
  };

  const handleAddStudentRow = async (batchId) => {
    try {
      const res = await api.post('/followup/rows', {
        month: selectedMonth,
        weekNumber: selectedWeek,
        startDate: monthStartDate,
        batchId,
      });
      if (res.data?.row) {
        setBatchSections((prev) =>
          prev.map((sec) =>
            sec.batch._id === batchId
              ? { ...sec, rows: [...sec.rows, res.data.row] }
              : sec
          )
        );
      }
    } catch (err) {
      showToast('Could not add row', 'error');
    }
  };

  const handleSelectStudent = (batchId, rowId, student) => {
    setActiveDropdownRow(null);
    setSearchQueries((prev) => ({ ...prev, [rowId]: '' }));
    saveRowPatch(batchId, rowId, { studentId: student._id });
  };

  const handleClearStudent = (batchId, rowId) => {
    saveRowPatch(batchId, rowId, { studentId: null });
  };

  const handleDeleteRow = async (batchId, rowId) => {
    try {
      await api.delete(`/followup/rows/${rowId}`);
      setBatchSections((prev) =>
        prev.map((sec) => {
          if (sec.batch._id !== batchId) return sec;
          const remaining = sec.rows.filter((r) => r._id !== rowId);
          return { ...sec, rows: remaining };
        })
      );
      showToast('Row removed');
    } catch (err) {
      showToast('Failed to delete row', 'error');
    }
  };

  const handleToggleAttendance = (section, row, slotIdx) => {
    const scheduleType = section.batch.scheduleType === 'TTS' ? 'TTS' : 'MWF';
    const activeDates = weekSchedule[selectedWeek]?.[scheduleType] || [];
    const currentStatus = row.attendanceDates?.[slotIdx]?.status || '';
    const nextStatus =
      ATTENDANCE_CYCLE[
        (ATTENDANCE_CYCLE.indexOf(currentStatus) + 1) % ATTENDANCE_CYCLE.length
      ];

    const updatedDates = [0, 1, 2].map((idx) => ({
      date:
        activeDates[idx]?.iso ||
        section.weekDates?.[idx] ||
        row.attendanceDates?.[idx]?.date ||
        '',
      status:
        idx === slotIdx
          ? nextStatus
          : row.attendanceDates?.[idx]?.status || '',
    }));

    patchRowState(section.batch._id, row._id, (r) => ({
      ...r,
      attendanceDates: updatedDates,
    }));
    saveRowPatch(section.batch._id, row._id, { attendanceDates: updatedDates });
  };

  const handleScreenshotUpload = async (batchId, rowId, file) => {
    if (!file) return;
    const formData = new FormData();
    formData.append('screenshot', file);

    setSavingRowId(rowId);
    try {
      const res = await api.post(
        `/followup/rows/${rowId}/screenshot`,
        formData,
        { headers: { 'Content-Type': 'multipart/form-data' } }
      );
      patchRowState(batchId, rowId, (r) => ({
        ...r,
        screenshotDriveFileId: res.data.screenshotDriveFileId,
        screenshotDriveUrl: res.data.screenshotDriveUrl,
      }));
      showToast('Screenshot uploaded to Drive');
    } catch (err) {
      showToast(
        err.response?.data?.message || 'Screenshot upload failed',
        'error'
      );
    } finally {
      setSavingRowId(null);
    }
  };

  const openWhatsAppNotice = (batch, row) => {
    const rawPhone = (
      row.dialedContact ||
      row.student?.parentsPhone ||
      row.student?.studentPhone ||
      ''
    ).replace(/\D/g, '');

    if (!rawPhone) {
      showToast('No phone number available for this student', 'error');
      return;
    }

    const formattedPhone = rawPhone.startsWith('92')
      ? rawPhone
      : `92${rawPhone.replace(/^0/, '')}`;

    const absentDates = (row.attendanceDates || [])
      .filter((d) => d.status === 'A')
      .map((d) => formatColumnDate(d.date))
      .join(', ');

    const template =
      activeFaculty?.whatsappTemplate ||
      'Assalam-o-Alaikum, this is a follow-up reminder from Aptech regarding {studentName} (Batch {batchCode}). Absent on: {dates}. Kindly ensure regular attendance.';

    const message = template
      .replace(/\{studentName\}/gi, row.student?.studentName || 'Student')
      .replace(/\{batchCode\}/gi, batch.batchCode)
      .replace(/\{dates\}/gi, absentDates || 'recent classes');

    window.open(
      `https://wa.me/${formattedPhone}?text=${encodeURIComponent(message)}`,
      '_blank'
    );
  };

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const res = await api.get('/excel/export', {
        params: {
          month: selectedMonth,
          startDate: monthStartDate,
          facultyId: activeFaculty?._id || activeFacultyId,
        },
        responseType: 'blob',
      });

      const url = window.URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `FollowUp_${selectedMonth}.xlsx`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      showToast('Excel file exported!');
    } catch (err) {
      showToast('Export failed — verify /api/excel/export route', 'error');
    } finally {
      setExporting(false);
    }
  };

  const handleSyncGoogleSheet = async () => {
    setSyncing(true);
    try {
      const res = await api.post('/sync/google-sheet', {
        month: selectedMonth,
        startDate: monthStartDate,
        facultyId: activeFaculty?._id || activeFacultyId,
      });
      showToast(res.data?.message || 'Synced to Google Sheet!');
    } catch (err) {
      showToast(
        err.response?.data?.message || 'Google Sheet sync failed',
        'error'
      );
    } finally {
      setSyncing(false);
    }
  };

  const handleWipeMonth = async () => {
    if (
      !window.confirm(
        `Are you sure you want to wipe all follow-up rows for ${selectedMonth}?`
      )
    ) {
      return;
    }

    try {
      await api.delete('/followup/wipe-month', {
        params: {
          month: selectedMonth,
          facultyId: activeFaculty?._id || activeFacultyId,
        },
      });
      showToast(`Cleared ${selectedMonth} rows`);
      fetchWorkspace();
    } catch (err) {
      showToast(
        err.response?.data?.message || 'Wipe month endpoint not configured',
        'error'
      );
    }
  };

  const isAdmin = user?.role === 'admin';

  return (
    <div className="min-h-screen bg-slate-50 pb-16">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed top-5 right-5 z-50 px-4 py-2.5 rounded-lg shadow-lg text-sm font-medium text-white ${
            toast.type === 'error' ? 'bg-rose-600' : 'bg-emerald-600'
          }`}
        >
          {toast.message}
        </div>
      )}

      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 pt-6 space-y-5">
        {/* Top Controls Bar */}
        <div className="bg-white border border-slate-200/80 rounded-xl px-4 py-3.5 shadow-xs flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3">
            {/* Month Picker */}
            <input
              type="month"
              value={selectedMonth}
              onChange={(e) => handleMonthChange(e.target.value)}
              className="border border-slate-200 rounded-lg px-3 py-2 text-sm font-medium text-slate-700 bg-white focus:outline-none focus:border-emerald-500"
            />

            {/* Custom Month Start Date Picker */}
            <div className="flex items-center gap-2 border border-slate-200 rounded-lg px-3 py-1.5 bg-slate-50">
              <span className="text-xs font-semibold text-slate-500 whitespace-nowrap">
                Start Date:
              </span>
              <input
                type="date"
                value={monthStartDate}
                onChange={(e) => setMonthStartDate(e.target.value)}
                className="bg-transparent text-sm font-medium text-slate-700 focus:outline-none"
              />
            </div>

            {/* Week #1 - #4 Switcher */}
            <div className="flex items-center bg-slate-100 p-1 rounded-lg border border-slate-200/70">
              {[1, 2, 3, 4].map((wk) => (
                <button
                  key={wk}
                  type="button"
                  onClick={() => setSelectedWeek(wk)}
                  className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition-all ${
                    selectedWeek === wk
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Week # {wk}
                </button>
              ))}
            </div>
          </div>

          {/* Right Action Buttons */}
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleSyncGoogleSheet}
              disabled={syncing}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition disabled:opacity-60"
            >
              {syncing ? 'Syncing...' : 'Sync to Google Sheet'}
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={exporting}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-white transition disabled:opacity-60"
            >
              {exporting ? 'Exporting...' : 'Export .xlsx'}
            </button>

            <button
              type="button"
              onClick={handleWipeMonth}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 transition"
            >
              Wipe Month
            </button>
          </div>
        </div>

        {/* Batch Sections */}
        {loading ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
            Loading follow-up workspace...
          </div>
        ) : batchSections.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center text-sm text-slate-500">
            No ongoing batches assigned to this faculty yet.
          </div>
        ) : (
          batchSections.map((section) => {
            const { batch, students, rows } = section;
            const scheduleType = batch.scheduleType === 'TTS' ? 'TTS' : 'MWF';
            const activeDates =
              weekSchedule[selectedWeek]?.[scheduleType] || [];

            return (
              <div
                key={batch._id}
                className="bg-white border border-slate-200/90 rounded-xl shadow-xs overflow-visible"
              >
                {/* Batch Header */}
                <div className="px-5 py-3.5 border-b border-slate-200/80 flex flex-wrap items-center justify-between gap-3 bg-slate-50/60 rounded-t-xl">
                  <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm">
                    <span className="font-semibold text-slate-700">
                      Batch:{' '}
                      <span className="text-emerald-600 font-bold">
                        {batch.batchCode}
                      </span>
                    </span>
                    <span className="text-slate-600 font-medium">
                      {batch.timings || scheduleType}
                    </span>
                    {batch.coordinatorName && (
                      <span className="text-slate-500">
                        Coordinator:{' '}
                        <strong className="text-slate-700 font-semibold">
                          {batch.coordinatorName}
                        </strong>
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => handleAddStudentRow(batch._id)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 bg-white hover:bg-emerald-50 border border-slate-200 transition"
                  >
                    + Add Student Row
                  </button>
                </div>

                {/* Batch Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-[11px] font-bold uppercase tracking-wider text-slate-500 bg-slate-50/40">
                        <th className="py-3 px-3 w-12 text-center">S.#</th>
                        <th className="py-3 px-3 w-36">Enrollment ID</th>
                        <th className="py-3 px-3 min-w-[230px]">Student Name</th>
                        {[0, 1, 2].map((slotIdx) => (
                          <th
                            key={slotIdx}
                            className="py-3 px-2 w-20 text-center"
                          >
                            {activeDates[slotIdx]?.label ||
                              formatColumnDate(section.weekDates?.[slotIdx])}
                          </th>
                        ))}
                        <th className="py-3 px-3 min-w-[190px]">
                          Faculty Remarks
                        </th>
                        <th className="py-3 px-3 w-40">Follow-Up Date</th>
                        <th className="py-3 px-3 w-40">Medium</th>
                        <th className="py-3 px-3 w-44">Faculty Phone</th>
                        <th className="py-3 px-3 w-36">WhatsApp / Proof</th>
                        {isAdmin && (
                          <>
                            <th className="py-3 px-3 min-w-[160px]">
                              Coordinator Remarks
                            </th>
                            <th className="py-3 px-2 w-20 text-center">
                              Verified
                            </th>
                          </>
                        )}
                        <th className="py-3 px-2 w-12 text-center">Del</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                      {rows.map((row, idx) => {
                        const student = row.student;
                        const query = (
                          searchQueries[row._id] || ''
                        ).toLowerCase();

                        const filteredStudents = students.filter(
                          (st) =>
                            st.studentName?.toLowerCase().includes(query) ||
                            st.enrollmentNo?.toLowerCase().includes(query)
                        );

                        return (
                          <tr
                            key={row._id}
                            className="hover:bg-slate-50/70 transition-colors"
                          >
                            {/* S.# */}
                            <td className="py-2.5 px-3 text-center text-slate-400 font-medium">
                              {idx + 1}
                            </td>

                            {/* Enrollment ID */}
                            <td className="py-2.5 px-3 font-mono text-xs text-slate-600">
                              {student?.enrollmentNo || '—'}
                            </td>

                            {/* Student Name Selector */}
                            <td className="py-2.5 px-3 relative">
                              {student && activeDropdownRow !== row._id ? (
                                <div className="flex items-center justify-between gap-2 border border-slate-200 rounded-lg px-2.5 py-1.5 bg-white">
                                  <div className="min-w-0">
                                    <div className="font-semibold text-slate-800 text-xs truncate">
                                      {student.studentName}
                                    </div>
                                    {student.email && (
                                      <div className="text-[11px] text-slate-400 truncate">
                                        {student.email}
                                      </div>
                                    )}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleClearStudent(batch._id, row._id)
                                    }
                                    title="Unassign student"
                                    className="text-slate-400 hover:text-rose-600 text-xs px-1"
                                  >
                                    ✕
                                  </button>
                                </div>
                              ) : (
                                <div className="relative">
                                  <input
                                    type="text"
                                    placeholder="-- Search Name or ID --"
                                    value={searchQueries[row._id] ?? ''}
                                    onFocus={() =>
                                      setActiveDropdownRow(row._id)
                                    }
                                    onChange={(e) => {
                                      setActiveDropdownRow(row._id);
                                      setSearchQueries((prev) => ({
                                        ...prev,
                                        [row._id]: e.target.value,
                                      }));
                                    }}
                                    className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:border-emerald-500"
                                  />

                                  {activeDropdownRow === row._id && (
                                    <div className="absolute left-0 right-0 mt-1 max-h-48 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg z-30">
                                      {filteredStudents.length === 0 ? (
                                        <div className="px-3 py-2 text-xs text-slate-400">
                                          No matching students in{' '}
                                          {batch.batchCode}
                                        </div>
                                      ) : (
                                        filteredStudents.map((st) => (
                                          <button
                                            key={st._id}
                                            type="button"
                                            onClick={() =>
                                              handleSelectStudent(
                                                batch._id,
                                                row._id,
                                                st
                                              )
                                            }
                                            className="w-full text-left px-3 py-2 hover:bg-emerald-50 border-b border-slate-100 last:border-0"
                                          >
                                            <div className="text-xs font-semibold text-slate-800">
                                              {st.studentName}
                                            </div>
                                            <div className="text-[11px] text-slate-500">
                                              {st.enrollmentNo || 'No ID'}
                                              {st.studentPhone
                                                ? ` • ${st.studentPhone}`
                                                : ''}
                                            </div>
                                          </button>
                                        ))
                                      )}
                                    </div>
                                  )}
                                </div>
                              )}
                            </td>

                            {/* 3 Attendance Toggle Buttons */}
                            {[0, 1, 2].map((slotIdx) => {
                              const status =
                                row.attendanceDates?.[slotIdx]?.status || '';
                              const badgeStyle =
                                status === 'A'
                                  ? 'bg-rose-50 text-rose-600 border-rose-200 font-bold'
                                  : status === 'P'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 font-bold'
                                  : 'bg-white text-slate-400 border-slate-200';

                              return (
                                <td
                                  key={slotIdx}
                                  className="py-2.5 px-2 text-center"
                                >
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleToggleAttendance(
                                        section,
                                        row,
                                        slotIdx
                                      )
                                    }
                                    className={`w-12 h-8 rounded-md border text-xs transition ${badgeStyle}`}
                                  >
                                    {status || '—'}
                                  </button>
                                </td>
                              );
                            })}

                            {/* Faculty Remarks */}
                            <td className="py-2.5 px-3">
                              <input
                                type="text"
                                placeholder="Reason / remarks..."
                                value={row.facultyRemarks || ''}
                                onChange={(e) =>
                                  patchRowState(batch._id, row._id, (r) => ({
                                    ...r,
                                    facultyRemarks: e.target.value,
                                  }))
                                }
                                onBlur={(e) =>
                                  saveRowPatch(batch._id, row._id, {
                                    facultyRemarks: e.target.value,
                                  })
                                }
                                className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:border-emerald-500"
                              />
                            </td>

                            {/* Follow-Up Date */}
                            <td className="py-2.5 px-3">
                              <input
                                type="date"
                                value={row.followUpDate || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  patchRowState(batch._id, row._id, (r) => ({
                                    ...r,
                                    followUpDate: val,
                                  }));
                                  saveRowPatch(batch._id, row._id, {
                                    followUpDate: val,
                                  });
                                }}
                                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-700 focus:outline-none focus:border-emerald-500"
                              />
                            </td>

                            {/* Medium */}
                            <td className="py-2.5 px-3">
                              <select
                                value={row.medium || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  patchRowState(batch._id, row._id, (r) => ({
                                    ...r,
                                    medium: val,
                                  }));
                                  saveRowPatch(batch._id, row._id, {
                                    medium: val,
                                  });
                                }}
                                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-700 bg-white focus:outline-none focus:border-emerald-500"
                              >
                                <option value="">Select...</option>
                                {MEDIUM_OPTIONS.map((m) => (
                                  <option key={m} value={m}>
                                    {m}
                                  </option>
                                ))}
                              </select>
                            </td>

                            {/* Faculty Phone */}
                            <td className="py-2.5 px-3">
                              <select
                                value={row.facultyPhone || ''}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  patchRowState(batch._id, row._id, (r) => ({
                                    ...r,
                                    facultyPhone: val,
                                  }));
                                  saveRowPatch(batch._id, row._id, {
                                    facultyPhone: val,
                                  });
                                }}
                                className="w-full border border-slate-200 rounded-lg px-2 py-1.5 text-xs text-slate-700 bg-white focus:outline-none focus:border-emerald-500"
                              >
                                <option value="">Select...</option>
                                {facultyPhones.map((ph, i) => {
                                  const label =
                                    typeof ph === 'string'
                                      ? ph
                                      : `${ph.label || ph.name} (${ph.number || ph.phone})`;
                                  const val =
                                    typeof ph === 'string'
                                      ? ph
                                      : ph.number || ph.phone;
                                  return (
                                    <option key={i} value={val}>
                                      {label}
                                    </option>
                                  );
                                })}
                              </select>
                            </td>

                            {/* WhatsApp & Screenshot Proof */}
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => openWhatsAppNotice(batch, row)}
                                  disabled={!student}
                                  title="Open WhatsApp Message"
                                  className="px-2 py-1 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200 disabled:opacity-40"
                                >
                                  WA
                                </button>

                                <label
                                  title="Upload WhatsApp Screenshot"
                                  className="px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 border border-slate-200 cursor-pointer"
                                >
                                  Proof
                                  <input
                                    type="file"
                                    accept="image/*"
                                    className="hidden"
                                    onChange={(e) =>
                                      handleScreenshotUpload(
                                        batch._id,
                                        row._id,
                                        e.target.files?.[0]
                                      )
                                    }
                                  />
                                </label>

                                {row.screenshotDriveUrl && (
                                  <a
                                    href={row.screenshotDriveUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="text-[11px] text-emerald-600 underline"
                                  >
                                    View
                                  </a>
                                )}
                              </div>
                            </td>

                            {/* Admin-only Coordinator Remarks & Verification */}
                            {isAdmin && (
                              <>
                                <td className="py-2.5 px-3">
                                  <input
                                    type="text"
                                    placeholder="Coordinator note..."
                                    value={row.coordinatorRemarks || ''}
                                    onChange={(e) =>
                                      patchRowState(
                                        batch._id,
                                        row._id,
                                        (r) => ({
                                          ...r,
                                          coordinatorRemarks: e.target.value,
                                        })
                                      )
                                    }
                                    onBlur={(e) =>
                                      saveRowPatch(batch._id, row._id, {
                                        coordinatorRemarks: e.target.value,
                                      })
                                    }
                                    className="w-full border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 focus:outline-none focus:border-emerald-500"
                                  />
                                </td>
                                <td className="py-2.5 px-2 text-center">
                                  <input
                                    type="checkbox"
                                    checked={Boolean(row.managerVerified)}
                                    onChange={(e) => {
                                      const checked = e.target.checked;
                                      patchRowState(
                                        batch._id,
                                        row._id,
                                        (r) => ({
                                          ...r,
                                          managerVerified: checked,
                                        })
                                      );
                                      saveRowPatch(batch._id, row._id, {
                                        managerVerified: checked,
                                      });
                                    }}
                                    className="h-4 w-4 accent-emerald-600 cursor-pointer"
                                  />
                                </td>
                              </>
                            )}

                            {/* Delete Row */}
                            <td className="py-2.5 px-2 text-center">
                              <button
                                type="button"
                                onClick={() =>
                                  handleDeleteRow(batch._id, row._id)
                                }
                                title="Delete row"
                                className="text-slate-400 hover:text-rose-600 text-xs px-1"
                              >
                                🗑
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {savingRowId && (
                  <div className="px-5 py-1.5 text-[11px] text-emerald-600 bg-emerald-50/50 border-t border-slate-100">
                    Saving changes...
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Bottom Sticky Faculty Sheet Tabs */}
      {facultyTabs.length > 0 && (
        <div className="fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 px-6 py-2 flex items-center gap-2 z-20 overflow-x-auto">
          <span className="text-xs font-medium text-slate-400 mr-1">
            Sheet Tabs:
          </span>
          {facultyTabs.map((fac) => {
            const isActive = fac._id === activeFacultyId;
            return (
              <button
                key={fac._id}
                type="button"
                onClick={() => setActiveFacultyId(fac._id)}
                className={`px-3.5 py-1.5 rounded-md text-xs font-semibold transition whitespace-nowrap ${
                  isActive
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {fac.displayName}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}