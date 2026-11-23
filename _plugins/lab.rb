# frozen_string_literal: true

# Site-specific helpers for the lab website.
#
# 1. Alumni (status: alumni in _members/) are listed on the Team page but do not get
#    their own profile page; their name links to the profile URL in their file.
# 2. Liquid filters used by the publication templates:
#      {{ pub.authors | format_authors }}         author list, lab members in bold
#      {{ site.data.publications | member_publications: member }}
#                                                 papers with this member as an author

require "cgi"
require "set"

module LabSite
  # How many authors to show in full before shortening the list.
  FULL_LIST_LIMIT = 10

  module_function

  def normalize_name(text)
    text.to_s.unicode_normalize(:nfkd).gsub(/\p{Mn}/, "").downcase
        .gsub(/[-‐–]/, " ").gsub(/[^a-z\s]/, "").squeeze(" ").strip
  end

  def author_key(author)
    return nil unless author.is_a?(Hash) && author["family"]

    normalize_name("#{author['given']} #{author['family']}")
  end

  def member_names(member)
    Array(member["author_names"]).map { |n| normalize_name(n) }.to_set
  end

  def all_member_names(site)
    site.collections["members"].docs.flat_map { |d| Array(d.data["author_names"]) }
        .map { |n| normalize_name(n) }.to_set
  end

  # "Aleksandar Z." + "Obradovic" -> "Obradovic AZ"
  def short_name(author)
    return author["name"].to_s unless author["family"]

    initials = author["given"].to_s.split(/[\s.\-]+/).reject(&:empty?).map { |p| p[0].upcase }.join
    [author["family"], initials].reject(&:empty?).join(" ")
  end
end

Jekyll::Hooks.register :site, :post_read do |site|
  site.collections["members"].docs.each do |doc|
    next unless doc.data["status"] == "alumni"

    # Keep alumni in site.members for the Team page, but do not write a page for them.
    doc.data["published"] = false
    doc.data["sitemap"] = false
  end
end

module LabSite
  module Filters
    def format_authors(authors)
      authors = Array(authors)
      return "" if authors.empty?

      site = @context.registers[:site]
      lab = LabSite.all_member_names(site)
      is_member = authors.map { |a| lab.include?(LabSite.author_key(a)) }

      shown = if authors.length <= LabSite::FULL_LIST_LIMIT
                (0...authors.length).to_a
              else
                keep = [0, 1, 2, authors.length - 2, authors.length - 1]
                keep += is_member.each_index.select { |i| is_member[i] }
                keep.uniq.sort
              end

      parts = []
      shown.each_with_index do |i, n|
        parts << "…" if n.positive? && i != shown[n - 1] + 1
        name = CGI.escapeHTML(LabSite.short_name(authors[i]))
        parts << (is_member[i] ? "<strong>#{name}</strong>" : name)
      end
      parts.join(", ")
    end

    def member_publications(publications, member)
      names = LabSite.member_names(member)
      return [] if names.empty?

      Array(publications).select do |pub|
        Array(pub["authors"]).any? { |a| names.include?(LabSite.author_key(a)) }
      end
    end
  end
end

Liquid::Template.register_filter(LabSite::Filters)
